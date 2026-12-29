package httpapitest

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

// The browser approves two independent two-image batches in one billed run.
func serveBudgetBrowser(t *testing.T, ctx context.Context, r *gin.Engine, accounts *auth.Service,
	ms *storefront.Service, local *storage.Store, service *agent.Service, chat string, image agent.MediaSelection) {
	t.Helper()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db := accounts.DB
	const admin = "budget-admin"
	const user = "media-test-user"
	check(db.Create(&auth.User{ID: admin, Email: "budget-admin@example.test", Role: "admin",
		PasswordHash: "unused"}).Error)
	check(scope.EnsurePersonal(db, user))
	policies := &platform.Service{DB: db}
	creditsapi.Register(r, accounts, ms, nil, local)
	platformapi.Register(r, accounts, policies, local)
	cs := &credits.Service{DB: db, Models: ms}
	_, err := cs.Publish(ctx, admin, chat, credits.PriceInput{TemplateRevision: "chat-v1:1",
		Rules: []credits.Rule{{Action: "inference", Unit: "request", Rate: "1250"},
			{Action: "compaction", Unit: "request", Rate: "1250"}}})
	check(err)
	listFixture(t, cs, admin, chat, 1)
	setting, err := policies.Get(ctx)
	check(err)
	setting.Policy.CreditBillingMode = "enforced"
	_, err = policies.Update(ctx, admin, setting)
	check(err)
	id := scope.PersonalID(user)
	w, err := cs.Overview(ctx, admin, id, true)
	check(err)
	_, err = cs.Mutate(ctx, admin, id, credits.Mutation{Version: w.Version,
		RequestID: "1714b64a-944f-4c71-b722-7a1635f01141", Amount: "200000", Reason: "browser fixture"}, true)
	check(err)
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var body struct {
			Messages []struct{ Role string }
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			return nil, err
		}
		n := 1
		for _, message := range body.Messages {
			switch message.Role {
			case "user":
				n = 1
			case "tool":
				n++
			}
		}
		if n > 2 {
			return recoverySSE(map[string]any{"content": "两批完成"}, "stop"), nil
		}
		items := []any{}
		for i := 1; i <= 2; i++ {
			items = append(items, map[string]any{"kind": "image", "modelId": image.ID,
				"prompt": fmt.Sprintf("第 %d 批第 %d 张", n, i)})
		}
		call := map[string]any{"index": 0, "id": fmt.Sprintf("batch_%d", n), "type": "function",
			"function": map[string]any{"name": "ogc_create_media_batch",
				"arguments": mustJSON(map[string]any{"items": items})}}
		return recoverySSE(map[string]any{"tool_calls": []any{call}}, "tool_calls"), nil
	})}
	check(service.Queue.Start(ctx))
	serveAgentUIFixture(t, r)
}

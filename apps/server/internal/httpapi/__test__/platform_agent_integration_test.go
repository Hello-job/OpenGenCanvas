package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storefront"
)

func verifyAgentRuntimePolicy(t *testing.T, db *database.DB, crypto *storefront.Service,
	policies *platform.Service, media *generation.Service, mediaModel models.PublicModel) {
	t.Helper()
	ctx := context.Background()
	user := "platform-agent-user"
	if e := db.ORM.Create(&auth.User{ID: user, Email: "platform-agent@example.test", Role: "user", PasswordHash: "not-used"}).Error; e != nil {
		t.Fatal(e)
	}
	defer func() {
		db.ORM.Where("user_id = ?", user).Delete(&agent.Session{})
		db.ORM.Where("connection_id IN (?)", db.ORM.Model(&models.Connection{}).Select("id").Where("name = ?", "Platform agent fixture")).Delete(&models.Published{})
		db.ORM.Unscoped().Where("name = ?", "Platform agent fixture").Delete(&models.Connection{})
		db.ORM.Where("id = ?", user).Delete(&auth.User{})
	}()
	conn, e := crypto.SaveConnection(ctx, "", models.ConnectionInput{Name: "Platform agent fixture", Provider: "openai-compatible", BaseURL: "https://api.example.com/v1", APIKey: "agent-fixture-key", Enabled: imagePtr(true)})
	if e != nil {
		t.Fatal(e)
	}
	window, output := 32768, 1024
	upstream := "fixture-chat"
	model, e := crypto.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, TemplateID: models.ChatTemplateID, Enabled: imagePtr(true), UpstreamModel: &upstream, ChatConfig: &models.ChatConfig{CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}})
	if e != nil {
		t.Fatal(e)
	}
	catalog, e := crypto.PublicChat(ctx)
	if e != nil {
		t.Fatal(e)
	}
	revision := ""
	for _, entry := range catalog {
		if entry.ID == model.ID {
			revision = entry.Revision
		}
	}
	path, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, e := agent.New(db, crypto, "node", path, "")
	if e != nil {
		t.Fatal(e)
	}
	service.Media = media
	queue, e := jobs.NewWithQueues(db, slog.New(slog.NewTextHandler(io.Discard, nil)), jobs.Registration{Queue: "agents", Register: service.Register})
	if e != nil {
		t.Fatal(e)
	}
	service.Queue = queue
	change := func(fn func(*platform.Policy)) {
		saved, e := policies.Get(ctx)
		if e != nil {
			t.Fatal(e)
		}
		fn(&saved.Policy)
		if _, e = policies.Update(ctx, "platform-test-admin", saved); e != nil {
			t.Fatal(e)
		}
	}
	change(func(p *platform.Policy) {
		p.Task.ActiveAgent = 1
		p.Task.AgentModelCalls = 1
		p.Task.AgentToolCalls = 1
		p.Task.AgentMediaRequests = 1
		p.Task.AgentOutputTokens = 256
	})
	input := agent.Input{RequestID: "fa200000-0000-4000-8000-000000000001", ModelID: model.ID, ModelRevision: revision, Text: "policy fixture"}
	first, e := service.Accept(ctx, user, input)
	if e != nil {
		t.Fatal(e)
	}
	retry, e := service.Accept(ctx, user, input)
	if e != nil || retry.ID != first.ID {
		t.Fatal("Agent retry charged active quota", e)
	}
	input.RequestID = "fa200000-0000-4000-8000-000000000002"
	if _, e = service.Accept(ctx, user, input); !errors.Is(e, agent.ErrBusy) {
		t.Fatal("active Agent limit not consumed", e)
	}
	change(func(p *platform.Policy) {
		p.Task.AgentOutputTokens = 512
		p.Task.AgentModelCalls = 8
		p.Task.AgentToolCalls = 8
	})
	posts := 0
	wantTokens := 256
	mode := "model"
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts++
		var body struct {
			MaxTokens int `json:"max_tokens"`
		}
		json.NewDecoder(req.Body).Decode(&body)
		if body.MaxTokens != wantTokens {
			t.Errorf("wrong frozen output budget: %d", body.MaxTokens)
		}
		delta := map[string]any{"content": "finished"}
		finish := "stop"
		if posts == 1 {
			calls := []any{map[string]any{"index": 0, "id": "policy_call_1", "type": "function", "function": map[string]any{"name": "list_available_models", "arguments": "{}"}}}
			if mode == "tools" {
				calls = append(calls, map[string]any{"index": 1, "id": "policy_call_2", "type": "function", "function": map[string]any{"name": "list_available_models", "arguments": "{}"}})
			}
			if mode == "media" {
				calls = []any{}
				for i := range 2 {
					calls = append(calls, map[string]any{
						"index": i, "id": fmt.Sprintf("policy_media_%d", i), "type": "function",
						"function": map[string]any{
							"name":      v8CreateMedia,
							"arguments": `{"kind":"image","prompt":"fixture","parameters":{}}`,
						},
					})
				}
			}
			delta = map[string]any{"tool_calls": calls}
			finish = "tool_calls"
		}
		raw, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}})
		end, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}})
		sse := "data: " + string(raw) + "\n\ndata: " + string(end) + "\n\ndata: [DONE]\n\n"
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(sse))}, nil
	})}
	if e = service.Execute(ctx, first.ID); e != nil {
		t.Fatal(e)
	}
	detail, e := service.Run(ctx, user, first.ID, false)
	if e != nil || detail.Run.ErrorCode != "agent_model_limit" || posts != 1 {
		t.Fatal("frozen model call limit unused", detail.Run.ErrorCode, e, posts)
	}
	var frozen struct{ Policy platform.Policy }
	crypto.OpenExecution(first.ID, first.EncryptedSnapshot, &frozen)
	if frozen.Policy.Task.AgentOutputTokens != 256 {
		t.Fatal("Agent snapshot modified")
	}
	change(func(p *platform.Policy) { p.Task.AgentToolCalls = 1 })
	second, e := service.Accept(ctx, user, input)
	if e != nil {
		t.Fatal(e)
	}
	posts = 0
	wantTokens = 512
	mode = "tools"
	if e = service.Execute(ctx, second.ID); e != nil {
		t.Fatal(e)
	}
	detail, e = service.Run(ctx, user, second.ID, false)
	if e != nil || detail.Run.ErrorCode != "agent_tool_limit" || posts != 1 {
		t.Fatal("tool budget unused", detail.Run.ErrorCode, e, posts)
	}
	change(func(p *platform.Policy) { p.Task.AgentToolCalls = 8 })
	input.RequestID = "fa200000-0000-4000-8000-000000000003"
	input.MediaOptions = &agent.MediaOptions{PermissionMode: "manual", Image: &agent.MediaSelection{ID: mediaModel.ID, Revision: mediaModel.Revision}}
	third, e := service.Accept(ctx, user, input)
	if e != nil {
		t.Fatal(e)
	}
	// Keep budget admission coverage for frozen v8 calls; v9 waits for the first
	// completion before it can reach a second model-proposed media call.
	useAsynchronousMediaSnapshot(t, service, third)
	posts = 0
	mode = "media"
	if e = service.Execute(ctx, third.ID); e != nil {
		t.Fatal(e)
	}
	detail, e = service.Run(ctx, user, third.ID, false)
	if e != nil || detail.Run.Status != "waiting_approval" {
		t.Fatal("media budget fixture failed", detail.Run.ErrorCode, e)
	}
	var count int64
	db.ORM.Model(&agent.MediaRequest{}).Where("run_id = ?", third.ID).Count(&count)
	encoded, _ := json.Marshal(detail.Steps)
	if count != 1 || !bytes.Contains(encoded, []byte("media_request_limit")) {
		t.Fatal("media request budget not enforced", count)
	}
}

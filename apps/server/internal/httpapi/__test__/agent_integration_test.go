package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

func TestAgentIntegration(t *testing.T)               { agentIntegrationScenario(t, "plain") }
func TestAgentBillingIntegration(t *testing.T)        { agentIntegrationScenario(t, "shadow") }
func TestLogicalAgentIntegration(t *testing.T)        { agentIntegrationScenario(t, "logical") }
func TestAgentEnforcedCreditIntegration(t *testing.T) { agentIntegrationScenario(t, "enforced") }
func TestAgentMeteredCreditIntegration(t *testing.T)  { agentIntegrationScenario(t, "metered") }
func TestAgentAstraIntegration(t *testing.T)          { agentIntegrationScenario(t, "astra") }
func TestAgentGatewayCreditIntegration(t *testing.T) {
	t.Setenv("NEW_API_CHAT_PROFILES", `{"fixture-chat":{"compatibilityProfile":"generic-chat-v1",
 "maxTokensField":"max_tokens","contextWindow":128000,"maxOutputTokens":4096,
 "capabilitySource":"isolated fixture","allowedReasoningEfforts":[],"reasoningEffort":"provider-default"}}`)
	agentIntegrationScenario(t, "gateway")
}
func TestAgentSystemPromptProtectionIntegration(t *testing.T) {
	agentIntegrationScenario(t, "system-prompt-protection")
}
func TestAgentSessionTitleIntegration(t *testing.T) {
	agentIntegrationScenario(t, "session-title")
}
func TestAgentContextCompactionIntegration(t *testing.T) {
	agentIntegrationScenario(t, "compaction")
}
func TestAgentMediaContextIntegration(t *testing.T) {
	agentIntegrationScenario(t, "media-context")
}
func agentIntegrationScenario(t *testing.T, mode string) {
	billing := mode == "logical" || mode == "gateway" || mode == "shadow" || mode == "enforced" || mode == "metered"
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated test database required")
	}
	timeout := 90 * time.Second
	if os.Getenv("AGENT_RECOVERY_UI") != "" {
		timeout = 5 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e := database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	defer func() {
		for _, table := range []string{"agent_artifacts", "agent_steps", "agent_messages", "agent_runs", "agent_sessions"} {
			db.ORM.Exec("DELETE FROM " + table)
		}
		db.ORM.Exec("DELETE FROM users WHERE id LIKE 'agent-test-%'")
		db.ORM.Exec("DELETE FROM published_models WHERE connection_id IN (SELECT id FROM provider_connections WHERE name = 'Agent fixture')")
		db.ORM.Exec("DELETE FROM provider_connections WHERE name = 'Agent fixture'")
	}()
	password := "Agent fixture password 123!"
	hashed, _ := auth.HashPassword(password)
	for _, role := range []string{"user", "other"} {
		if e := db.ORM.Create(&auth.User{ID: "agent-test-" + role, Email: "agent-" + role + "@example.test", PasswordHash: hashed, Role: "user"}).Error; e != nil {
			t.Fatal(e)
		}
	}
	publicURL := "http://127.0.0.1:3030"
	if os.Getenv("AGENT_RECOVERY_UI") != "" {
		publicURL = "http://127.0.0.1:3037"
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	_, token, _ := accounts.Login(ctx, "agent-user@example.test", password)
	_, other, _ := accounts.Login(ctx, "agent-other@example.test", password)
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{8}, 32)))
	enabled := true
	baseURL := "https://api.deepseek.com/v1"
	if mode == "astra" {
		baseURL = "https://api.openai.com/v1"
	}
	connection, e := modelService.SaveConnection(ctx, "", models.ConnectionInput{
		Name: "Agent fixture", Provider: "openai-compatible", BaseURL: baseURL,
		APIKey: "fixture-key-never-expose", Enabled: &enabled,
	})
	if e != nil {
		t.Fatal(e)
	}
	upstream := "configured-deepseek-id"
	window, maxOutput := 128000, 8192
	config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens", IncludeUsage: true, ContextWindow: &window, MaxOutputTokens: &maxOutput, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	if mode == "astra" {
		upstream = "gpt-6.3-astra"
		config.CompatibilityProfile, config.MaxTokensField = "openai-chat-v1", "max_completion_tokens"
		config.AllowedReasoningEfforts = []string{"low", "high"}
	}
	model, e := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "DeepSeek fixture", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	if e != nil {
		t.Fatal(e)
	}
	creditService := &credits.Service{DB: db.ORM, Models: modelService}
	if e := db.ORM.Create(&auth.User{ID: "agent-test-billing-admin", Email: "agent-billing-admin@example.test", PasswordHash: hashed, Role: "admin"}).Error; e != nil {
		t.Fatal(e)
	}
	if _, e := creditService.Publish(
		ctx,
		"agent-test-billing-admin",
		model.ID,
		credits.PriceInput{
			Version:          0,
			TemplateRevision: "chat-v1:1",
			Rules: []credits.Rule{
				{Action: "inference", When: map[string]any{}, Unit: "request", Rate: "1250"},
				{Action: "compaction", When: map[string]any{}, Unit: "request", Rate: "1250"},
				{Action: "memory_extraction", When: map[string]any{}, Unit: "request", Rate: "1250"},
			},
		},
	); e != nil {
		t.Fatal(e)
	}
	listFixture(t, creditService, "agent-test-billing-admin", model.ID, 1)
	path, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, e := agent.New(db, modelService, "node", path, "")
	if e != nil {
		t.Fatal("build Agent runtime first: ", e)
	}
	var logs imageLog
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	queue, e := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register},
		jobs.Registration{Queue: agent.SessionTitleQueue, Register: service.RegisterSessionTitles})
	if e != nil {
		t.Fatal(e)
	}
	service.Queue = queue
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	agentapi.Register(router, accounts, service)
	registerModelRoutes(router, accounts, modelService)
	creditsapi.Register(router, accounts, modelService, nil, nil)
	platformapi.Register(router, accounts, &platform.Service{DB: db.ORM}, nil, modelService)
	request := func(method, path string, body any, cookie string, csrf bool, want int) *httptest.ResponseRecorder {
		t.Helper()
		approval := ""
		if confirmed, ok := body.(approvedSubmission); ok {
			body, approval = confirmed.body, confirmed.id
		}
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if approval != "" {
			req.Header.Set("X-OpenGenCanvas-Credit-Confirmation", approval)
		}
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		// Conversation turns must be accepted on the first POST even with enforced billing.
		if path != "/api/v1/agent/runs" && want >= 200 && want < 300 && w.Code == 409 {
			w = approveTestSubmission(t, router, req, raw, w)
		}
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	if mode == "astra" {
		testAgentAstra(t, ctx, service, request, token, model.ID)
		return
	}
	if mode == "system-prompt-protection" {
		exerciseAgentSystemPromptProtection(t, ctx, service, router, request, token, other, model.ID)
		return
	}
	if mode == "session-title" {
		service.TitleConnectionID, service.TitleModel = connection.ID, "qwen-flash"
		exerciseAgentSessionTitle(t, ctx, service, router, request, token, other, model.ID)
		return
	}
	if mode == "compaction" {
		defer queue.Stop(context.Background())
		exerciseAgentCompaction(t, ctx, db, service, router, request, queue.Start, token, model.ID)
		return
	}
	if mode == "media-context" {
		service.Media = generation.New(db, modelService, nil, nil)
		service.Media.Queue = queue
		defer queue.Stop(context.Background())
		exerciseAgentMediaContext(t, ctx, service, modelService, request, queue.Start, token, model.ID)
		return
	}
	if mode == "logical" || mode == "enforced" || mode == "metered" || mode == "gateway" {
		if err := scope.EnsurePersonal(db.ORM, "agent-test-user"); err != nil {
			t.Fatal(err)
		}
		_, adminToken, err := accounts.Login(ctx, "agent-billing-admin@example.test", password)
		if err != nil {
			t.Fatal(err)
		}
		if mode == "gateway" {
			testGatewayCredits(t, ctx, service, request, token, adminToken)
		} else if mode == "metered" {
			testAgentMeteredCredits(t, ctx, service, request, token, adminToken, model.ID)
		} else {
			id, rev := model.ID, "chat-v1:1"
			if mode == "logical" {
				id, rev = logicalAgentFixture(t, ctx, modelService, creditService, model.ID, config)
			}
			testAgentEnforcedCredits(t, ctx, service, request, token, adminToken, id, rev, mode == "logical")
		}
		return
	}
	t.Run("memory admin permissions", func(t *testing.T) { testMemorySettingsAdmin(t, db, accounts, token, model.ID, connection.ID, request) })
	request("GET", "/api/v1/agent/models", nil, "", false, 401)
	catalog := request("GET", "/api/v1/agent/models", nil, token, false, 200)
	if strings.Contains(catalog.Body.String(), "deepseek.com") || strings.Contains(catalog.Body.String(), "fixture-key") {
		t.Fatal("private model catalog")
	}
	t.Run("script catalog only includes explicitly enabled channel bindings", func(t *testing.T) {
		request("GET", "/api/v1/agent/models?scope=script", nil, "", false, 401)
		request("GET", "/api/v1/agent/models?scope=unknown", nil, token, false, 400)
		genericConfig := config
		genericConfig.CompatibilityProfile = "openai-chat-v1"
		genericConfig.AllowScript = true
		genericUpstream := "relay-writing-v1"
		generic, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "Generic LLM fixture", Enabled: &enabled, UpstreamModel: &genericUpstream, ChatConfig: &genericConfig})
		if err != nil {
			t.Fatal(err)
		}
		listFixture(t, creditService, "agent-test-billing-admin", generic.ID, 0)
		defer db.ORM.Delete(&models.Published{}, "id = ?", generic.ID)
		body := request("GET", "/api/v1/agent/models?scope=script", nil, token, false, 200).Body.String()
		if !strings.Contains(body, generic.ID) || strings.Contains(body, model.ID) || strings.Contains(body, "fixture-key") || strings.Contains(body, "deepseek.com") {
			t.Fatal("script LLM catalog missing enabled profile or exposing private config")
		}
		if !strings.Contains(request("GET", "/api/v1/agent/models", nil, token, false, 200).Body.String(), generic.ID) {
			t.Fatal("enabled OpenAI-compatible channel model missing from Agent")
		}
		if err = db.ORM.Model(&models.Published{}).Where("id = ?", generic.ID).Update("enabled", false).Error; err != nil {
			t.Fatal(err)
		}
		if strings.Contains(request("GET", "/api/v1/agent/models?scope=script", nil, token, false, 200).Body.String(), generic.ID) {
			t.Fatal("disabled LLM visible")
		}
	})
	request("POST", "/api/v1/agent/runs", nil, token, false, 403)
	if strings.Contains(request("GET", "/api/v1/models", nil, token, false, 200).Body.String(), model.ID) {
		t.Fatal("chat leaked into media catalog")
	}
	input := agent.Input{RequestID: "1714b64a-944f-4c71-b722-7a1635f01101", ModelID: model.ID, ModelRevision: "chat-v1:1", Text: "Save a draft"}
	var first agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes(), &first)
	var duplicate agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes(), &duplicate)
	if duplicate.ID != first.ID {
		t.Fatal("duplicate run")
	}
	changed := input
	changed.Text = "changed"
	request("POST", "/api/v1/agent/runs", changed, token, true, 409)
	request("GET", "/api/v1/agent/runs/"+first.ID, nil, other, false, 404)
	request("POST", "/api/v1/agent/runs/"+first.ID+"/stop", nil, other, true, 404)
	request("GET", "/api/v1/agent/runs/"+first.ID+"/events", nil, other, false, 404)
	request("GET", "/api/v1/agent/runs/"+first.ID+"/events", nil, "", false, 401)
	for _, query := range []string{"?after=-1", "?after=no", "?limit=0", "?limit=101"} {
		request("GET", "/api/v1/agent/runs/"+first.ID+"/events"+query, nil, token, false, 400)
	}
	request("GET", "/api/v1/agent/runs/"+first.ID+"/events?after=999", nil, token, false, 409)
	if first.EventCursor != 1 || duplicate.EventCursor != 1 || first.RootRunID != first.ID || first.WorkerAttempt != 0 {
		t.Fatal("queued event/idempotency")
	}
	readEvents := func(rid string) []agent.Event {
		t.Helper()
		after := int64(0)
		all := []agent.Event{}
		for {
			var page agent.EventPage
			body := request("GET", fmt.Sprintf("/api/v1/agent/runs/%s/events?after=%d&limit=2", rid, after), nil, token, false, 200).Body.Bytes()
			for _, secret := range []string{"fixture-key", "reasoning_content", "encrypted"} {
				if bytes.Contains(body, []byte(secret)) {
					t.Fatal("private event data", secret)
				}
			}
			if e := json.Unmarshal(body, &page); e != nil {
				t.Fatal(e)
			}
			for _, ev := range page.Events {
				if ev.RunID != rid || ev.Sequence != after+1 || ev.RootRunID != rid || ev.ParentRunID != nil || ev.TaskID != nil {
					t.Fatal("event order/scope", ev)
				}
				after = ev.Sequence
				all = append(all, ev)
			}
			if page.NextCursor != after {
				t.Fatal("cursor skipped unseen events")
			}
			if !page.HasMore {
				if page.NextCursor != page.LatestCursor {
					t.Fatal("incorrect event watermark")
				}
				break
			}
		}
		return all
	}
	request("GET", "/api/v1/agent/sessions/"+first.SessionID, nil, other, false, 404)
	request("GET", "/api/v1/agent/requests/"+input.RequestID, nil, token, false, 200)
	busy := input
	busy.RequestID = "1714b64a-944f-4c71-b722-7a1635f01120"
	busy.SessionID = first.SessionID
	busy.ExpectedRevision = 1
	request("POST", "/api/v1/agent/runs", busy, token, true, 409)
	staleModel := input
	staleModel.RequestID = "1714b64a-944f-4c71-b722-7a1635f01121"
	staleModel.ModelRevision = "chat-v1:0"
	request("POST", "/api/v1/agent/runs", staleModel, token, true, 409)
	var jobsCount int64
	db.ORM.Table("river_job").
		Where("kind = ? AND args->>'runId' = ?", "opengencanvas.agent.v1", first.ID).Count(&jobsCount)
	if jobsCount != 1 {
		t.Fatal("run/job not atomic/idempotent")
	}
	// A queue insertion error must roll back session, run and message together.
	if e := db.ORM.Exec(`CREATE FUNCTION agent_test_reject_job()
 RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF NEW.kind = 'opengencanvas.agent.v1' THEN RAISE EXCEPTION 'fixture'; END IF;
 RETURN NEW;
 END $$`).Error; e != nil {
		t.Fatal(e)
	}
	if e := db.ORM.Exec("CREATE TRIGGER agent_test_reject BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION agent_test_reject_job()").Error; e != nil {
		t.Fatal(e)
	}
	rollback := input
	rollback.RequestID = "1714b64a-944f-4c71-b722-7a1635f01102"
	request("POST", "/api/v1/agent/runs", rollback, token, true, 500)
	db.ORM.Exec("DROP TRIGGER agent_test_reject ON river_job")
	db.ORM.Exec("DROP FUNCTION agent_test_reject_job()")
	var count int64
	db.ORM.Model(&agent.Session{}).Where("user_id = ?", "agent-test-user").Count(&count)
	if count != 1 {
		t.Fatal("session rollback failed")
	}
	var eventCount int64
	if e := db.ORM.Model(&agent.Event{}).Count(&eventCount).Error; e != nil || eventCount != 1 {
		t.Fatal("queue rollback leaked event", e, eventCount)
	}
	var posts atomic.Int32
	sse := func(delta any, finish string) string {
		return fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}, "usage": map[string]int{"prompt_tokens": 23, "completion_tokens": 12, "total_tokens": 35}}))
	}
	var artifactID string
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.GetBody != nil {
			return nil, errors.New("billable request must not be replayable")
		}
		n := posts.Add(1)
		if req.Header.Get("Authorization") != "Bearer fixture-key-never-expose" || req.URL.String() != "https://api.deepseek.com/v1/chat/completions" {
			return nil, errors.New("wrong snapshot")
		}
		body, _ := io.ReadAll(req.Body)
		if !bytes.Contains(body, []byte(upstream)) {
			return nil, errors.New("wrong model")
		}
		if n > 1 && !bytes.Contains(body, []byte("private-thought-sentinel")) {
			return nil, errors.New("lost reasoning")
		}
		if n > 1 && !bytes.Contains(body, []byte("我会先保存这份草稿。")) {
			return nil, errors.New("lost public progress")
		}
		if n == 3 && !bytes.Contains(body, []byte("Saved draft")) {
			return nil, errors.New("lost history")
		}
		delta := map[string]any{"content": "Saved draft"}
		finish := "stop"
		if n == 1 {
			delta = map[string]any{"content": "我会先保存这份草稿。", "reasoning_content": "private-thought-sentinel", "tool_calls": []any{map[string]any{"index": 0, "id": "save_1", "type": "function", "function": map[string]any{"name": "save_creative_draft", "arguments": "{\"title\":\"Story\",\"content\":\"Scene one\"}"}}}}
			finish = "tool_calls"
		}
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(sse(delta, finish)))}, nil
	})}
	if billing {
		if _, e := creditService.Publish(
			ctx,
			"agent-test-billing-admin",
			model.ID,
			credits.PriceInput{
				Version:          1,
				TemplateRevision: "chat-v1:1",
				Rules: []credits.Rule{
					{Action: "inference", When: map[string]any{}, Unit: "request", Rate: "7000"},
					{Action: "compaction", When: map[string]any{}, Unit: "request", Rate: "7000"},
					{Action: "memory_extraction", When: map[string]any{}, Unit: "request", Rate: "7000"},
				},
			},
		); e != nil {
			t.Fatal(e)
		}
	}
	// Start the actual River worker and actual installed Pi process.
	if e := queue.Start(ctx); e != nil {
		t.Fatal(e)
	}
	defer queue.Stop(context.Background())
	wait := func(rid string) agent.Detail {
		t.Helper()
		for i := 0; i < 200; i++ {
			d, e := service.Run(ctx, "agent-test-user", rid, false)
			if e != nil {
				t.Fatal(e)
			}
			if d.Run.Status != "queued" && d.Run.Status != "running" {
				return d
			}
			time.Sleep(25 * time.Millisecond)
		}
		t.Fatal("run timeout")
		return agent.Detail{}
	}
	detail := wait(first.ID)
	if detail.Run.Status != "succeeded" {
		t.Fatalf("Pi execution: %#v steps=%#v", detail.Run, detail.Steps)
	}
	if billing {
		if detail.Run.Billing == nil || detail.Run.Billing.State != "settled" || detail.Run.Billing.Consumed == nil || *detail.Run.Billing.Consumed != "2500" {
			t.Fatal("inference envelope repriced", detail.Run.Billing)
		}
		for _, step := range detail.Steps {
			if step.Kind == "model" && (step.Billing == nil || step.Billing.State != "settled" || step.Billing.Consumed == nil || *step.Billing.Consumed != "1250") {
				t.Fatal("model receipt missing", step.Billing)
			}
		}
	}
	if posts.Load() != 2 || len(detail.Messages) != 4 {
		t.Fatalf("tool loop incomplete: posts=%d messages=%d", posts.Load(), len(detail.Messages))
	}
	public := request("GET", "/api/v1/agent/runs/"+first.ID, nil, token, false, 200).Body.String()
	for _, private := range []string{"fixture-key-never-expose", "encrypted", "reasoning_content"} {
		if strings.Contains(public, private) {
			t.Fatal("private data exposed: ", private)
		}
	}
	if !strings.Contains(public, `"reasoningText":"private-thought-sentinel"`) {
		t.Fatal("upstream reasoning not persisted for owner")
	}
	progressMessages := 0
	for _, message := range detail.Messages {
		if message.Role == "assistant" && bytes.Contains(message.Content, []byte("我会先保存这份草稿。")) {
			progressMessages++
			if bytes.Contains(message.Content, []byte("private-thought-sentinel")) || !bytes.Contains(message.Content, []byte("stepId")) {
				t.Fatal("public progress lost its step link or contains private reasoning")
			}
		}
	}
	if progressMessages != 1 {
		t.Fatal("public progress missing or duplicated", progressMessages)
	}
	events := readEvents(first.ID)
	seen := map[string]int{}
	var reasoning strings.Builder
	for _, ev := range events {
		seen[ev.Type]++
		if ev.Type == "phase_changed" {
			seen[ev.Payload.Phase]++
		}
		if ev.Type == "reasoning_delta" {
			reasoning.WriteString(ev.Payload.TextDelta)
		}
	}
	if reasoning.String() != "private-thought-sentinel" || seen["thinking"] != 1 || seen["responding"] != 2 ||
		seen["tool_started"] != 1 || seen["tool_finished"] != 1 || seen["run_finished"] != 1 ||
		seen["model_started"] != 2 {
		t.Fatal("missing execution events", seen)
	}
	if detail.Run.EventCursor != int64(len(events)) || detail.Run.WorkerAttempt != 1 || detail.Run.WorkerMaxAttempts != 3 || detail.Run.Phase != "finished" || detail.Run.StartedAt == nil || detail.Run.FinishedAt == nil {
		t.Fatal("run contract", detail.Run)
	}
	for _, step := range detail.Steps {
		if step.Attempt != 1 || step.MaxAttempts != 1 || step.Outcome != "success" || step.StartedAt == nil || step.FinishedAt == nil {
			t.Fatal("step contract", step)
		}
	}
	// Reconnect from the consistent snapshot cursor is read-only and empty.
	var caughtUp agent.EventPage
	json.Unmarshal(request("GET", fmt.Sprintf("/api/v1/agent/runs/%s/events?after=%d", first.ID, detail.Run.EventCursor), nil, token, false, 200).Body.Bytes(), &caughtUp)
	if len(caughtUp.Events) != 0 || caughtUp.HasMore || posts.Load() != 2 {
		t.Fatal("snapshot recovery replayed execution")
	}
	var artifacts []agent.Artifact
	db.ORM.Where("run_id = ?", first.ID).Find(&artifacts)
	if len(artifacts) != 1 {
		t.Fatal("draft not persisted")
	}
	artifactID = artifacts[0].ID
	request("GET", "/api/v1/agent/artifacts/"+artifactID, nil, token, false, 200)
	request("GET", "/api/v1/agent/artifacts/"+artifactID, nil, other, false, 404)
	var stored []agent.Message
	db.ORM.Where("run_id = ?", first.ID).Find(&stored)
	for _, m := range stored {
		if bytes.Contains(m.EncryptedPrivate, []byte("private-thought-sentinel")) {
			t.Fatal("reasoning stored plaintext")
		}
	}
	next := input
	next.RequestID = "1714b64a-944f-4c71-b722-7a1635f01103"
	next.SessionID = first.SessionID
	next.ExpectedRevision = 1
	next.Text = "Continue"
	var second agent.Run
	json.Unmarshal(request("POST", "/api/v1/agent/runs", next, token, true, 202).Body.Bytes(), &second)
	if d := wait(second.ID); d.Run.Status != "succeeded" {
		t.Fatal("continuation failed: ", d.Run.ErrorCode)
	}
	stale := next
	stale.RequestID = "1714b64a-944f-4c71-b722-7a1635f01104"
	request("POST", "/api/v1/agent/runs", stale, token, true, 409)
	// Stop queue before swapping transports; no races or real supplier requests.
	if e := queue.Stop(ctx); e != nil {
		t.Fatal(e)
	}
	t.Run("session model binding and isolation", func(t *testing.T) {
		alternateConfig := config
		alternateConfig.CompatibilityProfile = "openai-chat-v1"
		alternateUpstream := "fixture-openai-chat"
		alternate, e := modelService.SaveModel(ctx, "", models.ModelInput{
			ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "OpenAI-compatible fixture",
			Enabled: &enabled, UpstreamModel: &alternateUpstream, ChatConfig: &alternateConfig,
		})
		if e != nil {
			t.Fatal(e)
		}
		listFixture(t, creditService, "agent-test-billing-admin", alternate.ID, 0)
		switched := next
		switched.RequestID = "1714b64a-944f-4c71-b722-7a1635f01129"
		switched.ExpectedRevision = 2
		switched.ModelID, switched.ModelRevision = alternate.ID, alternate.ChatCapabilityRevision()
		request("POST", "/api/v1/agent/runs", switched, token, true, 409)
		// A new conversation can choose another model, but cannot read the first one's artifacts.
		isolated := input
		isolated.RequestID = "1714b64a-944f-4c71-b722-7a1635f01122"
		isolated.ModelID, isolated.ModelRevision = alternate.ID, alternate.ChatCapabilityRevision()
		var isolatedRun agent.Run
		decodeBillingResponse(t, request("POST", "/api/v1/agent/runs", isolated, token, true, 202), &isolatedRun)
		if isolatedRun.ModelID != alternate.ID || isolatedRun.SessionID == first.SessionID {
			t.Fatal("new session did not bind the selected model")
		}
		var isolatedPosts int
		service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
			posts.Add(1)
			isolatedPosts++
			payload, _ := io.ReadAll(req.Body)
			var upstreamInput struct{ Model string }
			if json.Unmarshal(payload, &upstreamInput) != nil || upstreamInput.Model != alternateUpstream {
				return nil, errors.New("new session dispatched the wrong model")
			}
			delta := map[string]any{"content": "That artifact is not available in this session"}
			finish := "stop"
			if isolatedPosts == 1 {
				delta = map[string]any{"tool_calls": []any{map[string]any{
					"index": 0, "id": "read_other", "type": "function",
					"function": map[string]any{
						"name":      "get_session_artifact",
						"arguments": mustJSON(map[string]string{"artifactId": artifactID}),
					},
				}}}
				finish = "tool_calls"
			} else if !bytes.Contains(payload, []byte("artifact_not_found")) ||
				bytes.Contains(payload, []byte("Scene one")) {
				return nil, errors.New("cross-session artifact access")
			}
			return &http.Response{
				StatusCode: 200,
				Body:       io.NopCloser(strings.NewReader(sse(delta, finish))),
				Header:     http.Header{"Content-Type": []string{"text/event-stream"}},
			}, nil
		})}
		if e := service.Execute(ctx, isolatedRun.ID); e != nil {
			t.Fatal(e)
		}
		isolatedDetail, _ := service.Run(ctx, "agent-test-user", isolatedRun.ID, false)
		if isolatedDetail.Run.Status != "succeeded" || isolatedPosts != 2 {
			t.Fatal("artifact tool isolation failed")
		}
		for _, step := range isolatedDetail.Steps {
			if step.Kind == "tool" &&
				(step.Status != "completed" || step.Outcome != "error" || step.ErrorCode != "artifact_not_found") {
				t.Fatal("tool failure reported as success", step)
			}
		}
	})
	t.Run("standalone creation scope", func(t *testing.T) {
		exerciseStandaloneCreation(t, ctx, service, model.ID, token, other, request)
	})
	t.Run("continue failed work", func(t *testing.T) {
		exerciseAgentRecovery(t, ctx, service, model.ID, token, other, request)
	})
	t.Run("memory write failure preserves completion", func(t *testing.T) {
		exerciseAgentMemoryCompletion(t, ctx, service, model.ID, connection.ID, token, other, request)
	})
	if os.Getenv("AGENT_RECOVERY_UI") != "" {
		serveAgentUIFixture(t, router)
	}
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		return nil, errors.New("connection lost after write")
	})}
	uncertain := input
	uncertain.RequestID = "1714b64a-944f-4c71-b722-7a1635f01105"
	r, e := service.Accept(ctx, "agent-test-user", uncertain)
	if e != nil {
		t.Fatal(e)
	}
	if e := service.Execute(ctx, r.ID); e != nil {
		t.Fatal(e)
	}
	d, _ := service.Run(ctx, "agent-test-user", r.ID, false)
	if billing && (d.Run.Billing == nil || d.Run.Billing.State != "uncertain" || d.Steps[0].Billing == nil || d.Steps[0].Billing.State != "uncertain") {
		t.Fatal("unknown charge was released", d.Run.Billing)
	}
	if d.Run.Status != "uncertain" || d.Run.RecoveryAction != "check_result" || d.Steps[0].Outcome != "uncertain" {
		t.Fatal("unknown POST not preserved: ", d.Run.Status)
	}
	before := posts.Load()
	if e := service.Execute(ctx, r.ID); e != nil {
		t.Fatal(e)
	}
	if posts.Load() != before {
		t.Fatal("unknown POST resent")
	}
	stoppedInput := input
	stoppedInput.RequestID = "1714b64a-944f-4c71-b722-7a1635f01106"
	r, e = service.Accept(ctx, "agent-test-user", stoppedInput)
	if e != nil {
		t.Fatal(e)
	}
	request("POST", "/api/v1/agent/runs/"+r.ID+"/stop", nil, token, true, 200)
	if e := service.Execute(ctx, r.ID); e != nil {
		t.Fatal(e)
	}
	if posts.Load() != before {
		t.Fatal("stopped job called provider")
	}
	stoppedEvents := readEvents(r.ID)
	request("POST", "/api/v1/agent/runs/"+r.ID+"/stop", nil, token, true, 200)
	if len(stoppedEvents) != 3 || len(readEvents(r.ID)) != 3 || stoppedEvents[2].Payload.Status != "cancelled" {
		t.Fatal("stop is not idempotent")
	}
	// Stop an in-flight request: cancel its context, persist uncertainty, never retry it.
	inflight := input
	inflight.RequestID = "1714b64a-944f-4c71-b722-7a1635f01123"
	r, e = service.Accept(ctx, "agent-test-user", inflight)
	if e != nil {
		t.Fatal(e)
	}
	entered := make(chan struct{})
	completed := make(chan error, 1)
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		close(entered)
		<-req.Context().Done()
		return nil, req.Context().Err()
	})}
	go func() { completed <- service.Execute(ctx, r.ID) }()
	select {
	case <-entered:
	case <-ctx.Done():
		t.Fatal("provider did not start")
	}
	request("POST", "/api/v1/agent/runs/"+r.ID+"/stop", nil, token, true, 200)
	if e := <-completed; e != nil {
		t.Fatal(e)
	}
	cancelled, _ := service.Run(ctx, "agent-test-user", r.ID, false)
	if billing && (cancelled.Run.Billing == nil || cancelled.Run.Billing.State != "uncertain") {
		t.Fatal("in-flight stop refunded", cancelled.Run.Billing)
	}
	if cancelled.Run.Status != "uncertain" || !cancelled.Run.StopRequested {
		t.Fatal("running cancellation lost uncertain outcome")
	}
	cancelEvents := readEvents(r.ID)
	foundStop := false
	for _, ev := range cancelEvents {
		if ev.Type == "stop_requested" {
			foundStop = ev.Payload.Phase == "stopping"
		}
	}
	if !foundStop || cancelEvents[len(cancelEvents)-1].Payload.Status != "uncertain" {
		t.Fatal("cancellation event contract")
	}
	before = posts.Load()
	disabled := input
	disabled.RequestID = "1714b64a-944f-4c71-b722-7a1635f01124"
	r, e = service.Accept(ctx, "agent-test-user", disabled)
	if e != nil {
		t.Fatal(e)
	}
	db.ORM.Model(&auth.User{}).Where("id = ?", "agent-test-user").Update("disabled", true)
	if e := service.Execute(ctx, r.ID); e != nil {
		t.Fatal(e)
	}
	disabledDetail, _ := service.Run(ctx, "agent-test-user", r.ID, false)
	if disabledDetail.Run.Status != "failed" || posts.Load() != before {
		t.Fatal("disabled account dispatched")
	}
	request("GET", "/api/v1/agent/runs/"+r.ID+"/events", nil, token, false, 401)
	db.ORM.Model(&auth.User{}).Where("id = ?", "agent-test-user").Update("disabled", false)
	// A rescued running job is not restarted from its prompt.
	rescued := input
	rescued.RequestID = "1714b64a-944f-4c71-b722-7a1635f01125"
	r, e = service.Accept(ctx, "agent-test-user", rescued)
	if e != nil {
		t.Fatal(e)
	}
	db.ORM.Model(&agent.Run{}).Where("id = ?", r.ID).Update("status", "running")
	if e := service.Execute(ctx, r.ID); e != nil {
		t.Fatal(e)
	}
	rescuedDetail, _ := service.Run(ctx, "agent-test-user", r.ID, false)
	if rescuedDetail.Run.Status != "interrupted" || posts.Load() != before {
		t.Fatal("rescued job restarted")
	}
	recoveredEvents := readEvents(r.ID)
	if len(recoveredEvents) != 3 || recoveredEvents[1].Type != "worker_recovered" || recoveredEvents[2].Payload.Status != "interrupted" {
		t.Fatal("worker recovery events")
	}
	// Two active Node processes consume the shared connection slots; a third job snoozes.
	slotRuns := []agent.Run{}
	for _, requestID := range []string{"1714b64a-944f-4c71-b722-7a1635f01126", "1714b64a-944f-4c71-b722-7a1635f01127", "1714b64a-944f-4c71-b722-7a1635f01128"} {
		v := input
		v.RequestID = requestID
		run, e := service.Accept(ctx, "agent-test-user", v)
		if e != nil {
			t.Fatal(e)
		}
		slotRuns = append(slotRuns, run)
	}
	slotsEntered := make(chan struct{}, 2)
	slotsDone := make(chan error, 2)
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		slotsEntered <- struct{}{}
		<-req.Context().Done()
		return nil, req.Context().Err()
	})}
	for _, run := range slotRuns[:2] {
		go func() { slotsDone <- service.Execute(ctx, run.ID) }()
	}
	for i := 0; i < 2; i++ {
		select {
		case <-slotsEntered:
		case <-ctx.Done():
			t.Fatal("slots did not start")
		}
	}
	before = posts.Load()
	if e := service.Execute(ctx, slotRuns[2].ID); e == nil {
		t.Fatal("connection concurrency ignored")
	}
	if posts.Load() != before {
		t.Fatal("third request exceeded connection slots")
	}
	for _, run := range slotRuns {
		if _, e := service.Stop(ctx, "agent-test-user", run.ID); e != nil {
			t.Fatal(e)
		}
	}
	for i := 0; i < 2; i++ {
		if e := <-slotsDone; e != nil {
			t.Fatal(e)
		}
	}
	// A failed event commit rolls back the tool artifact and receipt together.
	if e := db.ORM.Exec("CREATE FUNCTION agent_test_reject_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.type = 'tool_finished' AND NEW.payload->>'outcome' = 'success' THEN RAISE EXCEPTION 'fixture'; END IF; RETURN NEW; END $$").Error; e != nil {
		t.Fatal(e)
	}
	if e := db.ORM.Exec("CREATE TRIGGER agent_test_reject_event BEFORE INSERT ON agent_events FOR EACH ROW EXECUTE FUNCTION agent_test_reject_event()").Error; e != nil {
		t.Fatal(e)
	}
	atomicInput := input
	atomicInput.RequestID = "1714b64a-944f-4c71-b722-7a1635f01140"
	atomicRun, e := service.Accept(ctx, "agent-test-user", atomicInput)
	if e != nil {
		t.Fatal(e)
	}
	service.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
		posts.Add(1)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sse(map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": "atomic_save", "type": "function", "function": map[string]any{"name": "save_creative_draft", "arguments": "{\"title\":\"T\",\"content\":\"D\"}"}}}}, "tool_calls")))}, nil
	})}
	if e := service.Execute(ctx, atomicRun.ID); e != nil {
		t.Fatal(e)
	}
	db.ORM.Exec("DROP TRIGGER agent_test_reject_event ON agent_events")
	db.ORM.Exec("DROP FUNCTION agent_test_reject_event()")
	atomicDetail, _ := service.Run(ctx, "agent-test-user", atomicRun.ID, false)
	db.ORM.Model(&agent.Artifact{}).Where("run_id = ?", atomicRun.ID).Count(&count)
	if billing && (atomicDetail.Run.Billing == nil || atomicDetail.Run.Billing.State != "settled" || atomicDetail.Run.Billing.Consumed == nil || *atomicDetail.Run.Billing.Consumed != "7000") {
		t.Fatal("application failure refunded confirmed model call", atomicDetail.Run.Billing)
	}
	if count != 0 || atomicDetail.Run.Status != "failed" || len(atomicDetail.Messages) != 2 {
		t.Fatal("tool event and side effect not atomic")
	}
	for _, ev := range readEvents(atomicRun.ID) {
		if ev.Type == "tool_finished" && ev.Payload.Outcome == "success" {
			t.Fatal("rolled back success event")
		}
	}
	// Pi schema errors bypass execute; their failure receipt must still let the model continue.
	invalid := input
	invalid.RequestID = "1714b64a-944f-4c71-b722-7a1635f01141"
	invalidRun, e := service.Accept(ctx, "agent-test-user", invalid)
	if e != nil {
		t.Fatal(e)
	}
	invalidPosts := 0
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		invalidPosts++
		delta := map[string]any{"content": "Please provide a draft"}
		finish := "stop"
		if invalidPosts == 1 {
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": "invalid_save", "type": "function", "function": map[string]any{"name": "save_creative_draft", "arguments": "{\"title\":42}"}}}}
			finish = "tool_calls"
		} else {
			body, _ := io.ReadAll(req.Body)
			if !bytes.Contains(body, []byte("invalid_tool_arguments")) {
				return nil, errors.New("missing sanitized receipt")
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sse(delta, finish)))}, nil
	})}
	if e := service.Execute(ctx, invalidRun.ID); e != nil {
		t.Fatal(e)
	}
	invalidDetail, _ := service.Run(ctx, "agent-test-user", invalidRun.ID, false)
	if invalidDetail.Run.Status != "succeeded" || invalidPosts != 2 {
		t.Fatal("Pi validation failure was not checkpointed", invalidDetail.Run.ErrorCode)
	}
	if invalidDetail.Steps[1].Outcome != "error" || invalidDetail.Steps[1].ErrorCode != "invalid_tool_arguments" {
		t.Fatal("validation result lost")
	}
	// Explicit rate limit rejection is a failed attempt, never an automatic model retry.
	limited := input
	limited.RequestID = "1714b64a-944f-4c71-b722-7a1635f01142"
	limitedRun, e := service.Accept(ctx, "agent-test-user", limited)
	if e != nil {
		t.Fatal(e)
	}
	before = posts.Load()
	service.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
		posts.Add(1)
		return &http.Response{StatusCode: 429, Body: io.NopCloser(strings.NewReader("private provider error"))}, nil
	})}
	if e := service.Execute(ctx, limitedRun.ID); e != nil {
		t.Fatal(e)
	}
	limitedDetail, _ := service.Run(ctx, "agent-test-user", limitedRun.ID, false)
	if posts.Load() != before+1 || limitedDetail.Run.Status != "failed" || limitedDetail.Run.RecoveryAction != "new_run" || limitedDetail.Steps[0].Attempt != 1 || limitedDetail.Steps[0].ErrorCode != "agent_upstream_rate_limited" {
		t.Fatal("rate limit retry contract")
	}
	// A rescued run is terminal even if the old process receives a late rejection.
	late := input
	late.RequestID = "1714b64a-944f-4c71-b722-7a1635f01143"
	lateRun, e := service.Accept(ctx, "agent-test-user", late)
	if e != nil {
		t.Fatal(e)
	}
	lateEntered, lateRelease := make(chan struct{}), make(chan struct{})
	lateDone := make(chan error, 1)
	service.Client = &http.Client{Transport: imageTransport(func(*http.Request) (*http.Response, error) {
		posts.Add(1)
		close(lateEntered)
		<-lateRelease
		return &http.Response{StatusCode: 429, Body: io.NopCloser(strings.NewReader("late rejection"))}, nil
	})}
	go func() { lateDone <- service.Execute(ctx, lateRun.ID) }()
	select {
	case <-lateEntered:
	case <-ctx.Done():
		t.Fatal("late response fixture did not start")
	}
	if e := service.Execute(ctx, lateRun.ID); e != nil {
		t.Fatal(e)
	}
	lateSnapshot, _ := service.Run(ctx, "agent-test-user", lateRun.ID, false)
	close(lateRelease)
	if e := <-lateDone; e != nil {
		t.Fatal(e)
	}
	lateFinal, _ := service.Run(ctx, "agent-test-user", lateRun.ID, false)
	if billing && (lateFinal.Run.Billing == nil || lateFinal.Run.Billing.State != "released") {
		t.Fatal("late rejection not reconciled", lateFinal.Run.Billing)
	}
	if lateFinal.Run.Status != "uncertain" || lateFinal.Run.WorkerAttempt != 2 || lateFinal.Run.EventCursor != lateSnapshot.Run.EventCursor || lateFinal.Steps[0].Outcome != "uncertain" {
		t.Fatal("late response mutated terminal history")
	}
	// Connection edits/disable affect new accepts; an accepted job retains its encrypted snapshot.
	frozen := input
	frozen.RequestID = "1714b64a-944f-4c71-b722-7a1635f01129"
	frozenRun, e := service.Accept(ctx, "agent-test-user", frozen)
	if e != nil {
		t.Fatal(e)
	}
	off := false
	_, e = modelService.SaveConnection(ctx, connection.ID, models.ConnectionInput{Name: "Agent fixture", Provider: "openai-compatible", BaseURL: "https://other.example.com/v1", APIKey: "fixture-replacement", Enabled: &off, Version: connection.Version})
	if e != nil {
		t.Fatal(e)
	}
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		if req.Header.Get("Authorization") != "Bearer fixture-key-never-expose" || req.URL.Host != "api.deepseek.com" {
			return nil, errors.New("snapshot replaced")
		}
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(sse(map[string]string{"content": "Frozen configuration"}, "stop")))}, nil
	})}
	if e := service.Execute(ctx, frozenRun.ID); e != nil {
		t.Fatal(e)
	}
	frozenDetail, _ := service.Run(ctx, "agent-test-user", frozenRun.ID, false)
	if frozenDetail.Run.Status != "succeeded" {
		t.Fatal("accepted snapshot was changed")
	}
	afterDisable := input
	afterDisable.RequestID = "1714b64a-944f-4c71-b722-7a1635f01130"
	if _, e := service.Accept(ctx, "agent-test-user", afterDisable); e == nil {
		t.Fatal("disabled connection accepted new run")
	}
	if billing {
		for _, table := range []string{"credit_accounts", "credit_entries", "credit_operations", "credit_reservations"} {
			var n int64
			if e := db.ORM.Table(table).Count(&n).Error; e != nil || n != 0 {
				t.Fatal("shadow inference mutated money", table, n, e)
			}
		}

	}
	if strings.Contains(logs.String(), "fixture-key-never-expose") || strings.Contains(logs.String(), "private-thought-sentinel") {
		t.Fatal("private log")
	}
}

func mustJSON(value any) string { v, _ := json.Marshal(value); return string(v) }

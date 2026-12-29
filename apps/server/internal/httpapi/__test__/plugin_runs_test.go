package httpapitest

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
)

func testPluginRunAcceptance(t *testing.T, f *feishuFixture) {
	t.Helper()
	ctx := context.Background()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	// Reuse the fixture's real model service through an independently registered formal Agent router.
	modelService := f.agents.Models
	enabled := true
	conn, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Plugin acceptance",
		Provider: "openai-compatible", BaseURL: "https://api.deepseek.com/v1", APIKey: "fixture", Enabled: &enabled})
	must(err)
	window, output := 128000, 8192
	upstream := "deepseek-chat"
	config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens",
		IncludeUsage: true, ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture",
		AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID,
		TemplateID: models.ChatTemplateID,
		Name:       "Plugin acceptance", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	must(err)
	service := &agent.Service{DB: f.db, Models: modelService, Feishu: f.service, RuntimePath: "fixture-unused"}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	service.Queue, err = jobs.NewWithQueues(f.db, logger, jobs.Registration{
		Queue: "agents", Register: service.Register})
	must(err)
	router := httpapi.New(func(context.Context) error { return nil }, logger, f.accounts)
	agentapi.Register(router, f.accounts, service)
	client := *f
	client.router = router
	in := map[string]any{"requestId": "88888888-8888-4888-8888-000000000001", "modelId": model.ID,
		"modelRevision": "chat-v1:1", "text": "读取授权文档", "pluginIds": []string{"feishu"}}
	// The previous test reinstalled disabled; an explicit selection must not bypass it.
	feishuRequire(t, client.request("POST", "/api/v1/agent/runs", f.cookie, in), 403)
	feishuRequire(t, f.request("PUT", "/api/v1/plugins/feishu", f.cookie, map[string]any{
		"version": 4, "enabled": true, "tools": []string{"feishu_connection", "feishu_read_document"}}), 200)
	response := client.request("POST", "/api/v1/agent/runs", f.cookie, in)
	feishuRequire(t, response, 202)
	var run agent.Run
	must(json.Unmarshal(response.Body.Bytes(), &run))
	replay := client.request("POST", "/api/v1/agent/runs", f.cookie, in)
	feishuRequire(t, replay, 202)
	var repeated agent.Run
	must(json.Unmarshal(replay.Body.Bytes(), &repeated))
	if run.ID != repeated.ID {
		t.Fatal("replay created a second run")
	}
	var session agent.Session
	must(f.db.ORM.First(&session, "id=?", run.SessionID).Error)
	if len(session.PluginIDs) != 1 || session.PluginIDs[0] != "feishu" {
		t.Fatal("session selection not persisted")
	}
	in["pluginIds"] = []string{}
	feishuRequire(t, client.request("POST", "/api/v1/agent/runs", f.cookie, in), 409)
	feishuRequire(t, client.request("POST", "/api/v1/agent/runs/"+run.ID+"/stop", f.cookie, nil), 200)
	in["sessionId"], in["expectedRevision"] = run.SessionID, 1
	in["requestId"] = "88888888-8888-4888-8888-000000000002"
	feishuRequire(t, client.request("POST", "/api/v1/agent/runs", f.other, in), 404)
	// Queue insertion failure rolls back the new run AND the updated session plugin selection.
	must(f.db.ORM.Exec(`CREATE FUNCTION reject_plugin_queue() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'fixture'; END $$;
 CREATE TRIGGER reject_plugin_queue BEFORE INSERT ON river_job
 FOR EACH ROW EXECUTE FUNCTION reject_plugin_queue()`).Error)
	feishuRequire(t, client.request("POST", "/api/v1/agent/runs", f.cookie, in), 500)
	must(f.db.ORM.First(&session, "id=?", run.SessionID).Error)
	if session.Revision != 1 || len(session.PluginIDs) != 1 {
		t.Fatal("failed queue insert committed selection")
	}
	must(f.db.ORM.Exec("DROP TRIGGER reject_plugin_queue ON river_job; DROP FUNCTION reject_plugin_queue()").Error)
	response = client.request("POST", "/api/v1/agent/runs", f.cookie, in)
	feishuRequire(t, response, 202)
	must(json.Unmarshal(response.Body.Bytes(), &run))
	must(f.db.ORM.First(&session, "id=?", run.SessionID).Error)
	if session.PluginIDs == nil || len(session.PluginIDs) != 0 {
		t.Fatal("empty selection reverted to inherited plugins")
	}
	feishuRequire(t, client.request("POST", "/api/v1/agent/runs/"+run.ID+"/stop", f.cookie, nil), 200)
	in["requestId"], in["expectedRevision"] = "88888888-8888-4888-8888-000000000003", 2
	delete(in, "pluginIds")
	response = client.request("POST", "/api/v1/agent/runs", f.cookie, in)
	feishuRequire(t, response, 202)
	must(json.Unmarshal(response.Body.Bytes(), &run))
	must(f.db.ORM.First(&session, "id=?", run.SessionID).Error)
	if session.PluginIDs == nil || len(session.PluginIDs) != 0 {
		t.Fatal("next turn discarded saved selection")
	}
	feishuRequire(t, client.request("POST", "/api/v1/agent/runs/"+run.ID+"/stop", f.cookie, nil), 200)
}

package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func TestScriptTasksIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	timeout := 90 * time.Second
	if os.Getenv("SCRIPT_TASK_UI") != "" {
		timeout = 30 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(database.Migrate(ctx, db))
	uid := func(n int) string { return fmt.Sprintf("bf000000-0000-4000-8000-%012d", n) }
	password := "Script backend fixture 123!"
	hashed, e := auth.HashPassword(password)
	must(e)
	for _, id := range []string{"script-backend-user", "script-backend-other"} {
		must(db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", PasswordHash: hashed, Role: "user"}).Error)
	}
	publicURL := "http://127.0.0.1:3030"
	if os.Getenv("SCRIPT_TASK_UI") != "" {
		publicURL = "http://127.0.0.1:3142"
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	_, token, e := accounts.Login(ctx, "script-backend-user@example.test", password)
	must(e)
	_, other, e := accounts.Login(ctx, "script-backend-other@example.test", password)
	must(e)
	modelService, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{37}, 32)))
	must(e)
	enabled := true
	connection, e := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Script backend fixture", Provider: "openai-compatible", BaseURL: "https://api.deepseek.com/v1", APIKey: "script-backend-fixture-secret", Enabled: &enabled})
	must(e)
	window, output := 128000, 8192
	upstream := "relay-writing-v1"
	config := models.ChatConfig{
		AllowScript: true, CompatibilityProfile: "deepseek-chat-v1",
		MaxTokensField: "max_tokens", IncludeUsage: true, ContextWindow: &window, MaxOutputTokens: &output,
		CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default",
	}
	model, e := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "Script text fixture", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	must(e)
	publishScenarioModel(t, modelService, model.ID)
	runtime, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, e := agent.New(db, modelService, "node", runtime, "")
	must(e)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, e := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register})
	must(e)
	service.Queue = queue
	canvases := canvas.New(db.ORM)
	canvases.ScriptResult = service.ResolveScriptResult
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	registerModelRoutes(router, accounts, modelService)
	canvasapi.Register(router, accounts, canvases)
	agentapi.Register(router, accounts, service)
	request := func(method, path string, body any, cookie string, want int) []byte {
		t.Helper()
		raw, e := json.Marshal(body)
		must(e)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	cid, nid, sid, page, requestID := uid(1), uid(2), uid(3), uid(4), uid(5)
	base := "/api/v1/canvases/" + cid
	request("PUT", base, map[string]string{"name": "Script tasks"}, token, 201)
	var lease canvas.Lease
	must(json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: page}, token, 200), &lease))
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	mode := "full"
	doc := &canvas.ScriptDocument{SchemaVersion: 1, Revision: 1, Brief: "车站的告别", Style: "电影", Assets: []canvas.ScriptAsset{}, Shots: []canvas.ScriptShot{{ID: sid, Duration: 5, Description: "旅人出发", AssetIDs: []string{}}}, Draft: &canvas.ScriptDraftRequest{ProtocolVersion: 2, RequestID: requestID, ModelID: model.ID, ModelRevision: "chat-v1:1", Mode: &mode, Text: "CLIENT TEXT MUST NOT BECOME THE PROMPT", BaseRevision: 1}}
	node := canvas.Node{ID: nid, Type: "script", SchemaVersion: 1, Name: "脚本", Size: canvas.Size{Width: 420, Height: 260}, Data: canvas.Data{Script: doc}}
	request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(6), Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}}, token, 200)
	input := agent.Input{RequestID: requestID, ModelID: model.ID, ModelRevision: "chat-v1:1", Script: &agent.ScriptInput{CanvasID: cid, NodeID: nid, ScriptRevision: 1, Mode: "full", CanvasRevision: 1, SessionID: page, LeaseGeneration: lease.Generation}}
	request("POST", "/api/v1/agent/runs", input, "", 401)
	request("POST", "/api/v1/agent/runs", input, other, 404)
	bad := input
	source := *input.Script
	bad.Script = &source
	source.LeaseGeneration++
	request("POST", "/api/v1/agent/runs", bad, token, 423)
	source = *input.Script
	source.CanvasRevision++
	request("POST", "/api/v1/agent/runs", bad, token, 409)
	bad = input
	bad.Text = "untrusted override"
	request("POST", "/api/v1/agent/runs", bad, token, 400)
	// Script access cannot be inferred from a display name or bypassed via a direct request.
	toggle := func(allowed bool) {
		must(db.ORM.Exec(`UPDATE published_models SET chat_config=jsonb_set(chat_config,
        '{allowScript}',to_jsonb(?::boolean)) WHERE id=?`, allowed, model.ID).Error)
	}
	toggle(false)
	if !bytes.Contains(request("POST", "/api/v1/agent/runs", input, token, 400), []byte("script_model_not_allowed")) {
		t.Fatal("script model restriction missing")
	}
	for _, table := range []string{"agent_runs", "agent_sessions", "agent_messages", "river_job"} {
		var count int64
		must(db.ORM.Table(table).Count(&count).Error)
		if count != 0 {
			t.Fatal("rejected model partially committed", table, count)
		}
	}
	toggle(true)
	// A queue insert failure must roll back the run, session and messages together.
	must(db.ORM.Exec(`CREATE FUNCTION script_task_queue_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'script fixture queue failure'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER script_task_queue_failure BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION script_task_queue_failure()`).Error)
	request("POST", "/api/v1/agent/runs", input, token, 500)
	for _, table := range []string{"agent_runs", "agent_sessions", "agent_messages", "river_job"} {
		var count int64
		must(db.ORM.Table(table).Count(&count).Error)
		if count != 0 {
			t.Fatal("admission partially committed", table, count)
		}
	}
	must(db.ORM.Exec(`DROP TRIGGER script_task_queue_failure ON river_job`).Error)
	var run agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &run))
	var frozen agent.Run
	must(db.ORM.First(&frozen, "id=?", run.ID).Error)
	var snap map[string]any
	must(modelService.OpenExecution(run.ID, frozen.EncryptedSnapshot, &snap))
	if snap["script"] == nil {
		t.Fatal("script context was not frozen")
	}
	var message agent.Message
	must(db.ORM.First(&message, "run_id=? AND role='user'", run.ID).Error)
	if bytes.Contains(message.Content, []byte("CLIENT TEXT")) || !bytes.Contains(message.Content, []byte("车站的告别")) {
		t.Fatal("prompt did not come from persisted script")
	}
	recovered := input
	source = *input.Script
	recovered.Script = &source
	source.CanvasRevision = 100
	source.LeaseGeneration = 100
	source.SessionID = uid(50)
	var replay agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", recovered, token, 202), &replay))
	if replay.ID != run.ID {
		t.Fatal("recovery generated a new run")
	}
	source.Mode = "assets"
	request("POST", "/api/v1/agent/runs", recovered, token, 409)
	previewPath := "/api/v1/agent/requests/" + requestID + "/script-preview"
	request("GET", previewPath, nil, token, 409)
	request("GET", previewPath, nil, other, 404)
	// This fixture supplies a worker terminal result. No queue worker or upstream
	// model is started; acceptance/queue/persistence use the real PostgreSQL path.
	must(db.ORM.Model(&agent.Run{}).Where("id=?", run.ID).Update("status", "succeeded").Error)
	outputJSON := `{"style":"水彩","assets":[{"key":"traveler","kind":"character","name":"旅人","description":"旧外套"}],"shots":[{"duration":5,"description":"旅人走入车站","shotSize":"全景","lighting":"晨光","dialogue":"再见","sound":"脚步","camera":"推进","assetKeys":["traveler"]}]}`
	content, _ := json.Marshal(map[string]string{"text": outputJSON})
	private, e := modelService.SealExecution("message:"+run.ID, map[string]any{"role": "assistant", "content": []any{map[string]any{"type": "text", "text": outputJSON}}})
	must(e)
	must(db.ORM.Create(&agent.Message{RunID: run.ID, Role: "assistant", Content: content, EncryptedPrivate: private}).Error)
	var preview, again agent.ScriptPreview
	must(json.Unmarshal(request("GET", previewPath, nil, token, 200), &preview))
	must(json.Unmarshal(request("GET", previewPath, nil, token, 200), &again))
	if preview.Script.Assets[0].ID != again.Script.Assets[0].ID || preview.Script.Shots[0].ID != again.Script.Shots[0].ID {
		t.Fatal("preview identities changed")
	}
	application := canvas.Batch{Access: access, RequestID: uid(7), BaseRevision: 1, ScriptApply: &canvas.ScriptApply{NodeID: nid, RequestID: requestID}, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: preview.Script}}}}}}
	altered := *preview.Script
	altered.Style = "forged result"
	badBatch := application
	badBatch.Nodes.Update = []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: &altered}}}}
	request("POST", base+"/batch", badBatch, token, 409)
	badBatch = application
	badBatch.ScriptApply = &canvas.ScriptApply{NodeID: nid, RequestID: uid(99)}
	request("POST", base+"/batch", badBatch, token, 404)
	badBatch = application
	badBatch.Generation++
	request("POST", base+"/batch", badBatch, token, 423)
	must(db.ORM.Exec(`CREATE FUNCTION script_apply_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'script fixture receipt failure'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER script_apply_failure BEFORE INSERT ON canvas_save_requests FOR EACH ROW EXECUTE FUNCTION script_apply_failure()`).Error)
	request("POST", base+"/batch", application, token, 500)
	var current canvas.Document
	must(json.Unmarshal(request("GET", base, nil, token, 200), &current))
	if current.Canvas.Revision != 1 || current.Nodes[0].Data.Script.Style != "电影" {
		t.Fatal("failed application partially committed")
	}
	must(db.ORM.Exec(`DROP TRIGGER script_apply_failure ON canvas_save_requests`).Error)
	request("POST", base+"/batch", application, token, 200)
	request("POST", base+"/batch", application, token, 200) // Unknown response recovers exact receipt.
	request("GET", previewPath, nil, token, 409)            // Frozen input is no longer the current draft.
	badBatch = application
	badBatch.RequestID = uid(8)
	badBatch.BaseRevision = 2
	request("POST", base+"/batch", badBatch, token, 409)
	current = canvas.Document{}
	must(json.Unmarshal(request("GET", base, nil, token, 200), &current))
	if current.Canvas.Revision != 2 || current.Nodes[0].Data.Script.Revision != 2 || current.Nodes[0].Data.Script.Draft != nil || current.Nodes[0].Data.Script.Style != "水彩" {
		t.Fatal("canonical result not saved")
	}
	for _, table := range []string{"agent_runs", "river_job"} {
		var count int64
		must(db.ORM.Table(table).Count(&count).Error)
		if count != 1 {
			t.Fatal("unexpected execution count", table, count)
		}
	}
	var count int64
	must(db.ORM.Table("image_tasks").Count(&count).Error)
	if count != 0 {
		t.Fatal("applying text result scheduled media")
	}
	for index, taskMode := range []string{"assets", "prompts"} {
		current = canvas.Document{}
		must(json.Unmarshal(request("GET", base, nil, token, 200), &current))
		nextDoc := current.Nodes[0].Data.Script
		nextDoc.Revision++
		operationID := uid(20 + index)
		nextDoc.Draft = &canvas.ScriptDraftRequest{ProtocolVersion: 2, RequestID: operationID, ModelID: model.ID, ModelRevision: "chat-v1:1", Mode: &taskMode, Text: "server task", BaseRevision: nextDoc.Revision}
		if taskMode == "prompts" {
			nextDoc.Draft.ShotIDs = []string{nextDoc.Shots[0].ID}
		}
		request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(30 + index), BaseRevision: current.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: nextDoc}}}}}}, token, 200)
		operation := agent.Input{RequestID: operationID, ModelID: model.ID, ModelRevision: "chat-v1:1", Script: &agent.ScriptInput{CanvasID: cid, NodeID: nid, ScriptRevision: nextDoc.Revision, Mode: taskMode, ShotIDs: nextDoc.Draft.ShotIDs, CanvasRevision: current.Canvas.Revision + 1, SessionID: page, LeaseGeneration: access.Generation}}
		var accepted agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", operation, token, 202), &accepted))
		must(db.ORM.Model(&agent.Run{}).Where("id=?", accepted.ID).Update("status", "succeeded").Error)
		var resultText string
		if taskMode == "assets" {
			resultText = fmt.Sprintf(`{"assets":[{"key":"person","kind":"character","name":"旅人","description":"AI replacement"},{"key":"station","kind":"scene","name":"车站","description":"晨雾"}],"shots":[{"id":%q,"assetKeys":["person","station"]}]}`, nextDoc.Shots[0].ID)
		} else {
			resultText = fmt.Sprintf(`{"shots":[{"id":%q,"imagePrompt":"@旅人在@车站","videoPrompt":"旅人走入车站，镜头推进"}]}`, nextDoc.Shots[0].ID)
		}
		public, _ := json.Marshal(map[string]string{"text": resultText})
		private, e := modelService.SealExecution("message:"+accepted.ID, map[string]any{"role": "assistant", "content": resultText})
		must(e)
		must(db.ORM.Create(&agent.Message{RunID: accepted.ID, Role: "assistant", Content: public, EncryptedPrivate: private}).Error)
		var validated agent.ScriptPreview
		must(json.Unmarshal(request("GET", "/api/v1/agent/requests/"+operationID+"/script-preview", nil, token, 200), &validated))
		if validated.Script.Shots[0].ID != nextDoc.Shots[0].ID || validated.Script.Shots[0].Description != nextDoc.Shots[0].Description || validated.Script.Assets[0].ID != nextDoc.Assets[0].ID || validated.Script.Assets[0].Description != "旧外套" {
			t.Fatal("partial operation overwrote original input")
		}
		apply := canvas.Batch{Access: access, RequestID: uid(40 + index), BaseRevision: current.Canvas.Revision + 1, ScriptApply: &canvas.ScriptApply{NodeID: nid, RequestID: operationID}, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: validated.Script}}}}}}
		request("POST", base+"/batch", apply, token, 200)
	}

	t.Run("media pixels to runtime and back to canonical script", func(t *testing.T) {
		testScriptReferenceMedia(t, ctx, db, service, modelService, canvases, model, config, request, token, false, false)
	})
	t.Run("native video audio timeline", func(t *testing.T) {
		testScriptReferenceMedia(t, ctx, db, service, modelService, canvases, model, config, request, token, true, false)
	})
	t.Run("native signed full video delivery", func(t *testing.T) {
		testScriptReferenceMedia(t, ctx, db, service, modelService, canvases, model, config, request, token, true, true)
	})
	if addr := os.Getenv("SCRIPT_TASK_UI"); addr != "" {
		if addr != "127.0.0.1:3141" || os.Getenv("SCRIPT_TASK_UI_INFO") == "" || os.Getenv("SCRIPT_TASK_UI_STOP") == "" {
			t.Fatal("loopback fixture and info/stop paths required")
		}
		current = canvas.Document{}
		must(json.Unmarshal(request("GET", base, nil, token, 200), &current))
		fixtureDoc := current.Nodes[0].Data.Script
		fixtureDoc.Revision++
		fixtureMode, fixtureRequest := "assets", uid(70)
		fixtureDoc.Draft = &canvas.ScriptDraftRequest{ProtocolVersion: 2, RequestID: fixtureRequest, ModelID: model.ID, ModelRevision: "chat-v1:1", Mode: &fixtureMode, Text: "server fixture task", BaseRevision: fixtureDoc.Revision}
		request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(71), BaseRevision: current.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &canvas.Data{Script: fixtureDoc}}}}}}, token, 200)
		fixtureInput := agent.Input{RequestID: fixtureRequest, ModelID: model.ID, ModelRevision: "chat-v1:1", Script: &agent.ScriptInput{CanvasID: cid, NodeID: nid, ScriptRevision: fixtureDoc.Revision, Mode: fixtureMode, CanvasRevision: current.Canvas.Revision + 1, SessionID: page, LeaseGeneration: access.Generation}}
		var accepted agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", fixtureInput, token, 202), &accepted))
		must(db.ORM.Model(&agent.Run{}).Where("id=?", accepted.ID).Update("status", "succeeded").Error)
		resultText := fmt.Sprintf(`{"assets":[{"key":"case","kind":"prop","name":"手提箱","description":"旧棕色皮箱"}],"shots":[{"id":%q,"assetKeys":["case"]}]}`, fixtureDoc.Shots[0].ID)
		public, _ := json.Marshal(map[string]string{"text": resultText})
		private, e := modelService.SealExecution("message:"+accepted.ID, map[string]any{"role": "assistant", "content": resultText})
		must(e)
		must(db.ORM.Create(&agent.Message{RunID: accepted.ID, Role: "assistant", Content: public, EncryptedPrivate: private}).Error)
		must(canvases.Release(ctx, "script-backend-user", cid, access))
		listener, e := net.Listen("tcp", addr)
		must(e)
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go func() { _ = server.Serve(listener) }()
		info, _ := json.Marshal(map[string]string{"email": "script-backend-user@example.test", "password": password, "canvasId": cid, "requestId": fixtureRequest, "nodeId": nid})
		must(os.WriteFile(os.Getenv("SCRIPT_TASK_UI_INFO"), info, 0600))
		t.Log("SCRIPT_TASK_UI_READY")
		for {
			if _, err := os.Stat(os.Getenv("SCRIPT_TASK_UI_STOP")); err == nil {
				break
			}
			select {
			case <-ctx.Done():
				t.Fatal("fixture timeout")
			case <-time.After(250 * time.Millisecond):
			}
		}
	}

}

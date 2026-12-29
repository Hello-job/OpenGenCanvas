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
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	studioapi "opengencanvas.local/server/internal/httpapi/studio"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/studio"
)

func TestDirectorTasksIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	timeout := 90 * time.Second
	if os.Getenv("DIRECTOR_PROMPT_UI") != "" {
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
	password := "Director task fixture 123!"
	hashed, e := auth.HashPassword(password)
	must(e)
	for _, id := range []string{"director-task-user", "director-task-other"} {
		must(db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", PasswordHash: hashed, Role: "user"}).Error)
	}
	publicURL := "http://127.0.0.1:3030"
	if os.Getenv("DIRECTOR_PROMPT_UI") != "" {
		publicURL = "http://127.0.0.1:3136"
		if os.Getenv("DIRECTOR_PROMPT_UI") == "127.0.0.1:18197" {
			publicURL = "http://127.0.0.1:3137"
		}
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	_, token, e := accounts.Login(ctx, "director-task-user@example.test", password)
	must(e)
	_, other, e := accounts.Login(ctx, "director-task-other@example.test", password)
	must(e)
	modelService, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{37}, 32)))
	must(e)
	enabled := true
	connection, e := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Director task fixture", Provider: "openai-compatible", BaseURL: "https://api.deepseek.com/v1", APIKey: "director-task-fixture-secret", Enabled: &enabled})
	must(e)
	window, output := 128000, 8192
	upstream := "deepseek-v4.1-flash"
	config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens", IncludeUsage: true, ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, e := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "Director text fixture", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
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
	cid, nid, page, requestID := uid(1), uid(2), uid(3), uid(4)
	base := "/api/v1/canvases/" + cid
	request("PUT", base, map[string]string{"name": "导演台提示词"}, token, 201)
	var lease canvas.Lease
	must(json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: page}, token, 200), &lease))
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	encoded, e := os.ReadFile("../../../../web/tests/fixtures/director.json")
	must(e)
	var doc canvas.DirectorDeskNodeDocument
	must(json.Unmarshal(encoded, &doc))
	doc.Project.CameraShots = nil
	doc.Generation = &canvas.DirectorGeneration{RequestID: requestID, ModelID: model.ID, ModelRevision: "chat-v1:1", DocumentUpdatedAt: doc.UpdatedAt, Prompt: "搭建车站，两位旅人告别", Status: "pending"}
	node := canvas.Node{ID: nid, Type: "director", Name: "3D 导演台", SchemaVersion: 1, Position: canvas.Point{X: 300, Y: 200}, Size: canvas.Size{Width: 420, Height: 236}, Data: canvas.Data{Prompt: doc.Generation.Prompt, Director: &doc}}
	request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(5), Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}}, token, 200)
	input := agent.Input{RequestID: requestID, ModelID: model.ID, ModelRevision: "chat-v1:1", Director: &agent.DirectorInput{CanvasID: cid, NodeID: nid, CanvasRevision: 1, SessionID: page, LeaseGeneration: lease.Generation, DocumentUpdatedAt: doc.UpdatedAt}}
	request("POST", "/api/v1/agent/runs", input, "", 401)
	request("POST", "/api/v1/agent/runs", input, other, 404)
	originalSource := *input.Director
	for index, status := range []int{409, 423, 409} {
		source := originalSource
		switch index {
		case 0:
			source.CanvasRevision = 2
		case 1:
			source.LeaseGeneration++
		case 2:
			source.DocumentUpdatedAt = "2026-01-01T00:00:00Z"
		}
		bad := input
		bad.Director = &source
		request("POST", "/api/v1/agent/runs", bad, token, status)
	}
	catalog := request("GET", "/api/v1/agent/models?scope=director", nil, token, 200)
	if !bytes.Contains(catalog, []byte(model.ID)) || bytes.Contains(catalog, []byte("fixture-secret")) {
		t.Fatal("invalid director catalog")
	}
	must(db.ORM.Exec(`CREATE FUNCTION director_queue_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'director fixture queue failure'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER director_queue_failure BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION director_queue_failure()`).Error)
	request("POST", "/api/v1/agent/runs", input, token, 500)
	for _, table := range []string{"agent_runs", "agent_sessions", "agent_messages", "river_job"} {
		var count int64
		must(db.ORM.Table(table).Count(&count).Error)
		if count != 0 {
			t.Fatal("admission partially committed", table, count)
		}
	}
	must(db.ORM.Exec(`DROP TRIGGER director_queue_failure ON river_job`).Error)
	var run agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &run))
	var frozen agent.Run
	must(db.ORM.First(&frozen, "id=?", run.ID).Error)
	var snapshot map[string]any
	must(modelService.OpenExecution(run.ID, frozen.EncryptedSnapshot, &snapshot))
	if snapshot["director"] == nil || snapshot["memory"] != nil {
		t.Fatal("scene not frozen or general memory inherited")
	}
	recovered := input
	source := *input.Director
	recovered.Director = &source
	source.CanvasRevision, source.SessionID, source.LeaseGeneration = 99, uid(90), 99
	var same agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", recovered, token, 202), &same))
	if same.ID != run.ID {
		t.Fatal("recovery created another run")
	}
	source.DocumentUpdatedAt = "2026-01-01T00:00:00Z"
	request("POST", "/api/v1/agent/runs", recovered, token, 409)
	previewPath := "/api/v1/agent/requests/" + requestID + "/director-preview"
	request("GET", previewPath, nil, token, 409)
	request("GET", previewPath, nil, other, 404)
	// Actual Node runtime/Go dispatch with simulated upstream; never paid suppliers.
	posts := 0
	resultProject := doc.Project
	resultProject.CameraShots = nil
	resultProject.Objects = append([]canvas.DirectorSceneObject(nil), doc.Project.Objects...)
	resultProject.Objects[0].Name = "车站全景"
	secondCharacter := resultProject.Objects[1]
	secondCharacter.ID, secondCharacter.Name = "traveler-b", "旅人B"
	secondCharacter.Position = canvas.DirectorVector3{2, 0, 0}
	secondCharacter.Rotation = canvas.DirectorVector3{0, -.7, 0}
	secondCharacter.MotionPath = nil
	secondCharacter.CharacterActionID = "none"
	secondCharacter.CharacterPoseID = "wave"
	resultProject.Objects = append(resultProject.Objects, secondCharacter,
		canvas.DirectorSceneObject{ID: "station-table", Kind: "cube", Name: "桌子", PropModelID: "table", Position: canvas.DirectorVector3{0, 0, -2}, Rotation: canvas.DirectorVector3{0, 0, 0}, Scale: canvas.DirectorVector3{1, 1, 1}, Color: "#777777"},
		canvas.DirectorSceneObject{ID: "station-chair", Kind: "cube", Name: "椅子", PropModelID: "chair", Position: canvas.DirectorVector3{1.5, 0, -2}, Rotation: canvas.DirectorVector3{0, -1.57, 0}, Scale: canvas.DirectorVector3{1, 1, 1}, Color: "#777777"})
	patchObjects := []any{map[string]any{"id": resultProject.Objects[0].ID, "name": "车站全景"}}
	for _, object := range resultProject.Objects[2:] {
		patchObjects = append(patchObjects, object)
	}
	resultJSON := string(mustJSON(map[string]any{"upsert": patchObjects}))
	finishReason := "stop"
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts++
		raw, _ := io.ReadAll(req.Body)
		var body map[string]json.RawMessage
		must(json.Unmarshal(raw, &body))
		if len(body["tools"]) != 0 || bytes.Contains(body["messages"], []byte("ogc_create_media")) {
			t.Fatal("director inherited general Agent tools")
		}
		if string(body["thinking"]) != `{"type":"disabled"}` || string(body["max_tokens"]) != "4096" || !bytes.Contains(body["messages"], []byte("upsert")) {
			t.Fatal("director did not use compact direct output within the configured budget")
		}
		stream := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{"content": resultJSON}, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finishReason}}, "usage": map[string]int{"prompt_tokens": 30, "completion_tokens": 25, "total_tokens": 55}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(stream)), Header: http.Header{"Content-Type": []string{"text/event-stream"}}}, nil
	})}
	must(service.Execute(ctx, run.ID))
	detail, e := service.Run(ctx, "director-task-user", run.ID, false)
	must(e)
	if detail.Run.Status != "succeeded" || posts != 1 {
		t.Fatal("director runtime failed", detail.Run.Status, detail.Run.ErrorCode, posts)
	}
	var preview, again agent.DirectorPreview
	must(json.Unmarshal(request("GET", previewPath, nil, token, 200), &preview))
	must(json.Unmarshal(request("GET", previewPath, nil, token, 200), &again))
	if string(mustJSON(preview)) != string(mustJSON(again)) || preview.Director.Generation.Status != "applied" || preview.Director.Project.Objects[0].Name != "车站全景" || len(preview.Director.Project.Objects) != 5 {
		t.Fatal("unstable/invalid scene result")
	}
	saveData := func(data canvas.Data, revision int64, id int) {
		request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: uid(id), BaseRevision: revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &data}}}}}, token, 200)
	}
	edited := node.Data
	edited.Prompt = "新的场景输入"
	saveData(edited, 1, 6)
	request("GET", previewPath, nil, token, 409)
	saveData(node.Data, 2, 7)
	modified := doc
	modified.UpdatedAt = "2026-11-02T00:00:00Z"
	edited = node.Data
	edited.Director = &modified
	saveData(edited, 3, 8)
	request("GET", previewPath, nil, token, 409)
	saveData(node.Data, 4, 9)
	// The normal scene save/receipt transaction must roll back as a whole.
	must(db.ORM.Exec(`CREATE FUNCTION director_result_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'director fixture receipt failure'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER director_result_failure BEFORE INSERT ON canvas_save_requests FOR EACH ROW EXECUTE FUNCTION director_result_failure()`).Error)
	applied := node.Data
	applied.Director = preview.Director
	application := canvas.Batch{Access: access, RequestID: uid(10), BaseRevision: 5, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nid, Changes: canvas.NodeChanges{Data: &applied}}}}}
	request("POST", base+"/batch", application, token, 500)
	current, e := canvases.Get(ctx, "director-task-user", cid)
	must(e)
	if current.Canvas.Revision != 5 || current.Nodes[0].Data.Director.Generation.Status != "pending" {
		t.Fatal("result partially committed")
	}
	must(db.ORM.Exec(`DROP TRIGGER director_result_failure ON canvas_save_requests`).Error)
	request("POST", base+"/batch", application, token, 200)
	request("POST", base+"/batch", application, token, 200)
	current, e = canvases.Get(ctx, "director-task-user", cid)
	must(e)
	if current.Canvas.Revision != 6 || current.Nodes[0].Data.Director.Generation.Status != "applied" {
		t.Fatal("scene did not persist once")
	}
	request("GET", previewPath, nil, token, 409)
	// A malformed model answer is a failed run; it never becomes a successful scene.
	doc.Generation.RequestID = uid(11)
	doc.UpdatedAt = "2026-11-02T01:00:00Z"
	doc.Generation.DocumentUpdatedAt = doc.UpdatedAt
	node.Data.Director = &doc
	saveData(node.Data, 6, 12)
	input.RequestID = doc.Generation.RequestID
	input.Director.CanvasRevision = 7
	input.Director.DocumentUpdatedAt = doc.UpdatedAt
	var invalid agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &invalid))
	resultJSON = `{"code":"fetch('https://example.test')"}`
	must(service.Execute(ctx, invalid.ID))
	detail, e = service.Run(ctx, "director-task-user", invalid.ID, false)
	must(e)
	if detail.Run.Status != "failed" || detail.Run.ErrorCode != "director_result_invalid" {
		t.Fatal("invalid output succeeded", detail.Run.Status, detail.Run.ErrorCode)
	}
	request("GET", "/api/v1/agent/requests/"+input.RequestID+"/director-preview", nil, token, 409)
	// A known truncated response remains failed; neither execution recovery nor
	// reading it again is permission to make another billable model request.
	doc.Generation.RequestID = uid(13)
	doc.UpdatedAt = "2026-11-02T02:00:00Z"
	doc.Generation.DocumentUpdatedAt = doc.UpdatedAt
	node.Data.Director = &doc
	saveData(node.Data, 7, 14)
	input.RequestID = doc.Generation.RequestID
	input.Director.CanvasRevision = 8
	input.Director.DocumentUpdatedAt = doc.UpdatedAt
	var truncated agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &truncated))
	finishReason = "length"
	resultJSON = `{"upsert":[{"id":"partial"`
	postsBefore := posts
	must(service.Execute(ctx, truncated.ID))
	must(service.Execute(ctx, truncated.ID))
	detail, e = service.Run(ctx, "director-task-user", truncated.ID, false)
	must(e)
	if detail.Run.Status != "failed" || detail.Run.ErrorCode != "agent_output_limit" || posts != postsBefore+1 {
		t.Fatal("truncated output applied or automatically retried", detail.Run.Status, detail.Run.ErrorCode, posts-postsBefore)
	}
	request("GET", "/api/v1/agent/requests/"+input.RequestID+"/director-preview", nil, token, 409)
	finishReason = "stop"
	// Disable config after acceptance; idempotency still restores the accepted run.
	must(db.ORM.Model(&models.Published{}).Where("id=?", model.ID).Update("enabled", false).Error)
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &same))
	if same.ID != truncated.ID {
		t.Fatal("disabled config replaced accepted run")
	}
	t.Run("owned visual reference and stale edge", func(t *testing.T) {
		testDirectorReferences(t, ctx, db, service, modelService, canvases, model, config, request, token)
	})

	t.Run("durable director conversation", func(t *testing.T) {
		testDirectorConversation(t, ctx, db, service, canvases, model, doc, request, token, other)
	})
	geometryDirectory := t.TempDir()
	t.Run("general geometry", func(t *testing.T) {
		if os.Getenv("STUDIO_SANDBOX_TEST") != "1" {
			t.Skip("STUDIO_SANDBOX_TEST=1 required")
		}
		geometryStorage, e := storage.NewLocal(geometryDirectory)
		must(e)
		service.Studios = &studio.Service{DB: db.ORM, Storage: geometryStorage,
			Sandbox: studio.Sandbox{Docker: "docker", Image: "opengencanvas-scene-runtime:local"}}
		studioapi.Register(router, accounts, service.Studios, service)
		testDirectorGeometry(t, ctx, db, service, canvases, model, doc, request, token, other)
	})
	if t.Failed() {
		return
	}
	if addr := os.Getenv("DIRECTOR_PROMPT_UI"); addr != "" {
		if (addr != "127.0.0.1:18196" && addr != "127.0.0.1:18197") || os.Getenv("DIRECTOR_PROMPT_UI_INFO") == "" || os.Getenv("DIRECTOR_PROMPT_UI_STOP") == "" {
			t.Fatal("loopback fixture required")
		}
		must(db.ORM.Model(&models.Published{}).Where("id=?", model.ID).Update("enabled", true).Error)
		must(canvases.Release(ctx, "director-task-user", cid, access))
		// The reference subtest's TempDir has already been removed. Browser
		// exports need storage owned by the enclosing test's full lifetime.
		service.Media.Storage, e = storage.NewLocal(t.TempDir())
		must(e)
		mediaapi.Register(router, accounts, service.Media)
		listener, e := net.Listen("tcp", addr)
		must(e)
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go func() { _ = server.Serve(listener) }()
		must(queue.Start(ctx))
		defer queue.Stop(context.Background())
		t.Log("DIRECTOR_PROMPT_UI_READY")
		for {
			if _, err := os.Stat(os.Getenv("DIRECTOR_PROMPT_UI_STOP")); err == nil {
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

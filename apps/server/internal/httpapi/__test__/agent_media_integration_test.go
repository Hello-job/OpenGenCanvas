package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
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

	"github.com/riverqueue/river"

	"openmera.local/server/internal/agent"
	"openmera.local/server/internal/agent/skills"
	"openmera.local/server/internal/apimart"
	"openmera.local/server/internal/auth"
	"openmera.local/server/internal/canvas"
	"openmera.local/server/internal/database"
	"openmera.local/server/internal/generation"
	"openmera.local/server/internal/httpapi"
	agentapi "openmera.local/server/internal/httpapi/agent"
	canvasapi "openmera.local/server/internal/httpapi/canvas"
	mediaapi "openmera.local/server/internal/httpapi/media"
	"openmera.local/server/internal/jobs"
	"openmera.local/server/internal/models"
	"openmera.local/server/internal/storage"
	"openmera.local/server/internal/storefront"
)

// Real PostgreSQL, Pi process, authenticated HTTP, River insertion and local files.
// Every upstream HTTP request is intercepted; this test cannot contact a provider.
func TestAgentMediaIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/openmera_auth_test_") {
		t.Fatal("isolated database required")
	}
	timeout := 5 * time.Minute
	if os.Getenv("AGENT_UI_FIXTURE") != "" {
		timeout = 30 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	hash, _ := auth.HashPassword("Media fixture password 123!")
	for _, suffix := range []string{"user", "other"} {
		if e = db.ORM.Create(&auth.User{ID: "media-test-" + suffix, Email: "media-" + suffix + "@example.test", Role: "user", PasswordHash: hash}).Error; e != nil {
			t.Fatal(e)
		}
	}
	budgetBrowser := os.Getenv("AGENT_UI_FIXTURE") != "" && os.Getenv("AGENT_BUDGET_BROWSER") == "1"
	defer func() {
		if budgetBrowser {
			return
		} // Immutable ledger entries require dropping this disposable database.
		// Task outputs reference assets; remove this fixture's metadata before deleting its files.
		if err := db.ORM.Exec("DELETE FROM image_task_outputs WHERE task_id IN (SELECT id FROM image_tasks WHERE user_id LIKE 'media-test-%')").Error; err != nil {
			t.Error(err)
		}
		db.ORM.Exec("DELETE FROM agent_image_upload_requests WHERE user_id LIKE 'media-test-%'")
		db.ORM.Exec("DELETE FROM agent_media_requests WHERE user_id LIKE 'media-test-%'")
		db.ORM.Exec("DELETE FROM agent_canvas_operations WHERE user_id LIKE 'media-test-%'")
		db.ORM.Exec("DELETE FROM canvas_nodes WHERE canvas_id IN (SELECT id FROM canvases WHERE owner_id LIKE 'media-test-%')")
		db.ORM.Exec("DELETE FROM river_job WHERE args->>'taskId' IN (SELECT id::text FROM image_tasks WHERE user_id LIKE 'media-test-%')")
		for _, table := range []string{"agent_media_requests", "video_assets", "image_assets", "image_tasks", "agent_events", "agent_artifacts", "agent_steps", "agent_messages", "agent_runs", "agent_sessions"} {
			filter := "user_id LIKE 'media-test-%'"
			if table == "agent_artifacts" || table == "agent_events" || table == "agent_steps" || table == "agent_messages" {
				filter = "run_id IN (SELECT id FROM agent_runs WHERE user_id LIKE 'media-test-%')"
			}
			if err := db.ORM.Exec("DELETE FROM " + table + " WHERE " + filter).Error; err != nil {
				t.Error(err)
			}
		}
		db.ORM.Exec("DELETE FROM canvases WHERE owner_id LIKE 'media-test-%'")
		db.ORM.Exec("DELETE FROM users WHERE id LIKE 'media-test-%'")
		if e := db.ORM.Exec("DELETE FROM published_models WHERE connection_id IN (SELECT id FROM provider_connections WHERE name LIKE 'Media fixture%')").Error; e != nil {
			t.Error(e)
		}
		if e := db.ORM.Exec("DELETE FROM provider_connections WHERE name LIKE 'Media fixture%'").Error; e != nil {
			t.Error(e)
		}
	}()
	origin := "http://127.0.0.1:3031"
	if budgetBrowser {
		origin = "http://127.0.0.1:3091"
	}
	accounts := auth.New(db.ORM, origin, nil)
	_, token, e := accounts.Login(ctx, "media-user@example.test", "Media fixture password 123!")
	if e != nil {
		t.Fatal(e)
	}
	_, other, _ := accounts.Login(ctx, "media-other@example.test", "Media fixture password 123!")
	ms, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{19}, 32)))
	if e != nil {
		t.Fatal(e)
	}
	yes := true
	conn, e := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Media fixture chat", Provider: "openai-compatible", BaseURL: "https://chat.example.com/v1", APIKey: "mock-chat-secret", Enabled: &yes})
	if e != nil {
		t.Fatal(e)
	}
	upstream := "deepseek-fixture"
	window, maxTokens := 128000, 8192
	chat, e := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, TemplateID: models.ChatTemplateID, Name: "DeepSeek 测试模型", Enabled: &yes, UpstreamModel: &upstream, ChatConfig: &models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &maxTokens, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}})
	if e != nil {
		t.Fatal(e)
	}
	batchConcurrency := 4
	mediaConn, e := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Media fixture provider", ConcurrencyLimit: &batchConcurrency, Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "mock-media-secret", Enabled: &yes})
	if e != nil {
		t.Fatal(e)
	}
	selections := map[string]*agent.MediaSelection{}
	for _, kind := range []string{"image", "video"} {
		template, name := "apimart:seedream-4.5", "Seedream 4.5 · 模拟图片"
		if kind == "video" {
			template, name = "apimart:seedance-1.5-pro", "Seedance 1.5 Pro · 模拟视频"
		}
		m, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: mediaConn.ID, TemplateID: template, Name: name, Enabled: &yes})
		if err != nil {
			t.Fatal(err)
		}
		if budgetBrowser {
			publishScenarioModel(t, ms, m.ID)
		}
		catalog, err := ms.AgentMediaCatalog(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range catalog {
			if row.ID == m.ID {
				if !row.CanGenerate {
					t.Fatal("not executable")
				}
				selections[kind] = &agent.MediaSelection{ID: m.ID, Revision: row.Revision}
			}
		}
	}
	public, e := ms.Public(ctx)
	if e != nil {
		t.Fatal(e)
	}
	for _, m := range public {
		if m.ID == selections["video"].ID && !m.CanGenerate {
			t.Fatal("reviewed canvas video execution was disabled")
		}
	}
	local, _ := storage.NewLocal(t.TempDir())
	video, e := os.ReadFile("../../storage/testdata/sample.mp4")
	if e != nil {
		t.Fatal(e)
	}
	var pic bytes.Buffer
	frame := image.NewRGBA(image.Rect(0, 0, 640, 360))
	for y := 0; y < 360; y++ {
		for x := 0; x < 640; x++ {
			frame.SetRGBA(x, y, color.RGBA{R: uint8(40 + x/4), G: uint8(60 + y/3), B: 120, A: 255})
		}
	}
	if e = png.Encode(&pic, frame); e != nil {
		t.Fatal(e)
	}
	var posts atomic.Int32
	var batchStarted atomic.Int32
	batchReady := make(chan struct{})
	media := generation.New(db, ms, &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
		reply := func(body string) *http.Response {
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}
		}
		if r.URL.Host == "media.example.com" {
			if r.Header.Get("Authorization") != "" {
				t.Error("credential on download")
			}
			data := pic.Bytes()
			if strings.HasSuffix(r.URL.Path, ".mp4") {
				data = video
			}
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(data))}, nil
		}
		if r.URL.Host != "api.apimart.ai" {
			return nil, errors.New("blocked nonfixture request")
		}
		if r.Header.Get("Authorization") != "Bearer mock-media-secret" {
			t.Error("wrong frozen credential")
		}
		if r.Method == "POST" {
			postID := posts.Add(1)
			var in map[string]any
			if e := json.NewDecoder(r.Body).Decode(&in); e != nil {
				return nil, e
			}
			if prompt, _ := in["prompt"].(string); strings.HasPrefix(prompt, "并发批量验收") {
				if batchStarted.Add(1) == 4 {
					close(batchReady)
				}
				select {
				case <-batchReady:
				case <-time.After(8 * time.Second):
					return nil, errors.New("batch was not submitted concurrently")
				case <-r.Context().Done():
					return nil, r.Context().Err()
				}
			}
			if in["prompt"] == "ambiguous" {
				return nil, errors.New("simulated unknown POST outcome")
			}
			kind := "image"
			if r.URL.Path == "/v1/videos/generations" {
				kind = "video"
				if in["model"] == "seedance-1-5-pro" && (in["duration"] != float64(5) || in["resolution"] != "720p" || in["aspect_ratio"] != "16:9" || in["audio"] != true) {
					t.Errorf("invalid video mapping: %v", in)
				}
			} else if r.URL.Path != "/v1/images/generations" {
				return nil, errors.New("unexpected endpoint")
			}
			return reply(fmt.Sprintf(`{"code":200,"data":[{"task_id":"%s_%d","status":"submitted"}]}`, kind, postID)), nil
		}
		id := strings.TrimPrefix(r.URL.Path, "/v1/tasks/")
		key, ext := "images", "png"
		if strings.HasPrefix(id, "video_") {
			key, ext = "videos", "mp4"
		}
		return reply(fmt.Sprintf(`{"code":200,"data":{"id":%q,"status":"completed","result":{%q:[{"url":["https://media.example.com/mock.%s"]}]}}}`, id, key, ext)), nil
	})}}, local)
	path, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, e := agent.New(db, ms, "node", path, "")
	if e != nil {
		t.Fatal(e)
	}
	service.Media = media
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, e := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register}, jobs.Registration{Queue: "images", Register: media.Register})
	if e != nil {
		t.Fatal(e)
	}
	defer queue.StopAndCancel(context.Background())
	service.Queue = queue
	media.Queue = queue
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	agentapi.Register(router, accounts, service)
	mediaapi.Register(router, accounts, media)
	registerModelRoutes(router, accounts, ms)
	canvases := canvas.New(db.ORM)
	media.Canvases = canvases
	canvasapi.Register(router, accounts, canvases)
	if budgetBrowser {
		serveBudgetBrowser(t, ctx, router, accounts, ms, local, service, chat.ID, *selections["image"])
		return
	}
	call := func(method, path string, body any, cookie string, csrf bool, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewReader(mustJSONBytes(body)))
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenMera-Request", "1")
		}
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		if strings.Contains(out.Body.String(), "mock-media-secret") || strings.Contains(out.Body.String(), "mock-chat-secret") {
			t.Fatal("credential leak")
		}
		return out
	}
	sse := func(delta any, finish string) string {
		return "data: " + mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}) + "\n\ndata: " + mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}}) + "\n\ndata: [DONE]\n\n"
	}
	serial := 0
	var lastInput agent.Input
	var referenceImage string
	var canvasPlan *canvas.AgentPlan
	execute := func(kind, mode, prompt, ending string, count int) (agent.Detail, []agent.MediaRequest) {
		t.Helper()
		serial++
		opts := agent.MediaOptions{PermissionMode: mode, Image: selections["image"], Video: selections["video"], ReferenceImageID: referenceImage, Canvas: canvasPlan}
		in := agent.Input{RequestID: fmt.Sprintf("93a00000-0000-4000-8000-%012d", serial), ModelID: chat.ID, ModelRevision: "chat-v1:1", Text: prompt, MediaOptions: &opts}
		run, e := service.Accept(ctx, "media-test-user", in)
		if e != nil {
			t.Fatal(e)
		}
		lastInput = in
		useAsynchronousMediaSnapshot(t, service, run)
		index := 0
		service.Client = &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
			body, _ := io.ReadAll(r.Body)
			if !bytes.Contains(body, []byte("generate_media")) {
				return nil, errors.New("missing media contract")
			}
			delta := map[string]any{"content": "请求已记录，请查看下方生成卡片。"}
			finish := "stop"
			if index < count {
				index++
				delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("media_%d", index), "type": "function", "function": map[string]any{"name": "generate_media", "arguments": mustJSON(map[string]any{"kind": kind, "prompt": prompt})}}}}
				finish = "tool_calls"
			} else if ending == "cancel" {
				if _, e := service.Stop(ctx, "media-test-user", run.ID); e != nil {
					return nil, e
				}
				return &http.Response{StatusCode: 429, Body: io.NopCloser(strings.NewReader("cancelled"))}, nil
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sse(delta, finish)))}, nil
		})}
		if e = service.Execute(ctx, run.ID); e != nil {
			t.Fatal(e)
		}
		detail, e := service.Run(ctx, "media-test-user", run.ID, false)
		if e != nil {
			t.Fatal(e)
		}
		rows, e := service.MediaRequests(ctx, "media-test-user", run.SessionID)
		if e != nil {
			t.Fatal(e)
		}
		if ending != "cancel" && detail.Run.Status != "waiting_approval" && detail.Run.Status != "waiting_external" && detail.Run.Status != "succeeded" {
			t.Fatalf("run %s: %s steps=%s", detail.Run.Status, detail.Run.ErrorCode, mustJSON(detail.Steps))
		}
		return detail, rows
	}
	countTasks := func() int64 {
		var n int64
		db.ORM.Model(&generation.Task{}).Where("user_id = ?", "media-test-user").Count(&n)
		return n
	}
	before := countTasks()
	manual, rows := execute("image", "manual", "模拟一张横向场景概念图", "", 1)
	if len(rows) != 1 || rows[0].Status != "pending" || countTasks() != before || posts.Load() != 0 {
		t.Fatalf("manual gate failed: %s", mustJSON(rows))
	}
	request := rows[0]
	decisionPath := "/api/v1/agent/media/" + request.ID + "/decision"
	listPath := "/api/v1/agent/sessions/" + manual.Run.SessionID + "/media"
	call("GET", listPath, nil, "", true, 401)
	call("GET", listPath, nil, other, true, 404)
	call("GET", listPath, nil, token, true, 200)
	decision := agent.MediaDecision{Revision: 1, Approve: true}
	call("POST", decisionPath, map[string]any{"revision": 1}, token, true, 400)
	call("POST", decisionPath, decision, other, true, 404)
	call("POST", decisionPath, decision, token, false, 403)
	call("POST", decisionPath, agent.MediaDecision{Revision: 9, Approve: true}, token, true, 409)
	var queueBefore int64
	db.ORM.Table("river_job").Where("kind = ?", "openmera.image.v1").Count(&queueBefore)
	// A failed event insert rolls back approval, business task and River insertion.
	if e = db.ORM.Exec(`CREATE FUNCTION media_reject_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.type = 'media_approved' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`).Error; e != nil {
		t.Fatal(e)
	}
	if e = db.ORM.Exec(`CREATE TRIGGER media_reject_event BEFORE INSERT ON agent_events FOR EACH ROW EXECUTE FUNCTION media_reject_event()`).Error; e != nil {
		t.Fatal(e)
	}
	call("POST", decisionPath, decision, token, true, 500)
	db.ORM.Exec("DROP TRIGGER media_reject_event ON agent_events")
	db.ORM.Exec("DROP FUNCTION media_reject_event()")
	if countTasks() != before {
		t.Fatal("failed approval left a task")
	}
	var receipts int64
	db.ORM.Table("river_job").Where("kind = ?", "openmera.image.v1").Count(&receipts)
	if receipts != queueBefore {
		t.Fatal("failed approval left queue receipt")
	}
	call("POST", decisionPath, decision, token, true, 200)
	call("POST", decisionPath, decision, token, true, 200)
	call("POST", decisionPath, agent.MediaDecision{Revision: 1, Approve: false}, token, true, 409)
	rows, _ = service.MediaRequests(ctx, "media-test-user", manual.Run.SessionID)
	if countTasks() != before+1 || rows[0].GenerationTaskID == nil || posts.Load() != 0 {
		t.Fatal("approval not idempotent or dispatched synchronously")
	}
	db.ORM.Table("river_job").Where("args->>'taskId' = ?", *rows[0].GenerationTaskID).Count(&receipts)
	if receipts != 1 {
		t.Fatal("missing/surplus River receipt")
	}
	worker := &generation.Worker{Service: media}
	complete := func(req agent.MediaRequest) generation.Task {
		t.Helper()
		if req.GenerationTaskID == nil {
			t.Fatal("missing task")
		}
		for i := 0; i < 4; i++ {
			_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: *req.GenerationTaskID}})
		}
		task, e := media.Get(ctx, "media-test-user", *req.GenerationTaskID)
		if e != nil {
			t.Fatal(e)
		}
		return task
	}
	imageTask := complete(rows[0])
	if imageTask.Status != "succeeded" || imageTask.Result == nil {
		t.Fatalf("image failed: %s", mustJSON(imageTask))
	}
	call("GET", imageTask.Result.URL, nil, token, true, 200)
	call("GET", imageTask.Result.URL, nil, other, true, 404)
	// A selected owned image is frozen into the run and forwarded after approval.
	referenceImage = imageTask.Result.ID
	referenceRun, referenceRows := execute("image", "manual", "商品展示图", "", 1)
	if len(referenceRows) != 1 || referenceRun.Run.MediaOptions.ReferenceImageID != referenceImage {
		t.Fatal("reference not saved in run")
	}
	call("POST", "/api/v1/agent/media/"+referenceRows[0].ID+"/decision", decision, token, true, 200)
	referenceRows, e = service.MediaRequests(ctx, "media-test-user", referenceRun.Run.SessionID)
	if e != nil || referenceRows[0].Generation == nil || len(referenceRows[0].Generation.InputAssetIDs) != 1 || referenceRows[0].Generation.InputAssetIDs[0] != referenceImage {
		t.Fatalf("reference not forwarded: %v", e)
	}
	changedReference := lastInput
	changedOptions := *changedReference.MediaOptions
	changedOptions.ReferenceImageID = ""
	changedReference.MediaOptions = &changedOptions
	if _, e = service.Accept(ctx, "media-test-user", changedReference); !errors.Is(e, agent.ErrConflict) {
		t.Fatalf("reference not covered by idempotency: %v", e)
	}
	changedReference.RequestID = "93a00000-0000-4000-8000-999999999999"
	changedReference.MediaOptions = lastInput.MediaOptions
	if _, e = service.Accept(ctx, "media-test-other", changedReference); !errors.Is(e, agent.ErrInvalid) {
		t.Fatalf("another account's reference accepted: %v", e)
	}
	referenceImage = ""
	// Canvas proposals use saved placeholders and accept jobs only in the canvas transaction.
	cid, sid := "93b00000-0000-4000-8000-000000000001", "93b00000-0000-4000-8000-000000000002"
	sourceID, out1, out2 := "93b00000-0000-4000-8000-000000000003", "93b00000-0000-4000-8000-000000000004", "93b00000-0000-4000-8000-000000000005"
	if _, e = canvases.Create(ctx, "media-test-user", cid, "套图测试"); e != nil {
		t.Fatal(e)
	}
	lease, e := canvases.Claim(ctx, "media-test-user", cid, canvas.LeaseInput{SessionID: sid})
	if e != nil {
		t.Fatal(e)
	}
	access := canvas.Access{SessionID: sid, Generation: lease.Generation}
	generationSettings := &canvas.Generation{ModelID: imageTask.ModelID, TemplateRevision: imageTask.TemplateRevision, Parameters: imageTask.Parameters, Drafts: map[string]map[string]any{}}
	makeNode := func(id string, data canvas.Data) canvas.Node {
		return canvas.Node{ID: id, Type: "image", SchemaVersion: 1, Name: "套图", Size: canvas.Size{Width: 480, Height: 270}, Data: data}
	}
	source := makeNode(sourceID, canvas.Data{AssetID: imageTask.Result.ID})
	n1 := makeNode(out1, canvas.Data{Generation: generationSettings})
	n2 := makeNode(out2, canvas.Data{Generation: generationSettings})
	edges := []canvas.Edge{
		{ID: "93b00000-0000-4000-8000-000000000006", Source: sourceID, Target: out1, SourcePort: "image", TargetPort: "reference-image"},
		{ID: "93b00000-0000-4000-8000-000000000007", Source: sourceID, Target: out2, SourcePort: "image", TargetPort: "reference-image"},
	}
	graph, e := canvases.Save(ctx, "media-test-user", cid, canvas.Batch{Access: access, RequestID: "93b00000-0000-4000-8000-000000000008", Nodes: canvas.NodeBatch{Create: []canvas.Node{source, n1, n2}}, Edges: canvas.EdgeBatch{Create: edges}})
	if e != nil {
		t.Fatal(e)
	}
	referenceImage = imageTask.Result.ID
	canvasPlan = &canvas.AgentPlan{CanvasID: cid, CanvasRevision: graph.Canvas.Revision, SessionID: sid, LeaseGeneration: lease.Generation, SourceNodeID: sourceID, NodeIDs: []string{out1, out2}}
	canvasRun, canvasRows := execute("image", "automatic", "商品图自动排列", "", 2)
	if len(canvasRows) != 2 || canvasRows[0].CanvasNodeID == nil || canvasRows[1].CanvasNodeID == nil || *canvasRows[0].CanvasNodeID != out1 || *canvasRows[1].CanvasNodeID != out2 || canvasRows[0].Status != "pending" {
		t.Fatal("canvas proposals missing")
	}
	canvasPlan = nil
	referenceImage = ""
	priorCount := countTasks()
	n1.Data.Prompt = canvasRows[0].Prompt
	graph, e = canvases.Save(ctx, "media-test-user", cid, canvas.Batch{Access: access, BaseRevision: graph.Canvas.Revision, RequestID: "93b00000-0000-4000-8000-000000000009", Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: out1, Changes: canvas.NodeChanges{Data: &n1.Data}}}}})
	if e != nil {
		t.Fatal(e)
	}
	canvasDecision := agent.CanvasSubmission{Revision: 1, CanvasRevision: graph.Canvas.Revision, SessionID: sid, LeaseGeneration: lease.Generation}
	canvasPath := "/api/v1/agent/media/" + canvasRows[0].ID + "/canvas-submit?canvasId=" + cid
	call("POST", canvasPath, canvasDecision, other, true, 404)
	staleDecision := canvasDecision
	staleDecision.CanvasRevision--
	call("POST", canvasPath, staleDecision, token, true, 409)
	wrongLease := canvasDecision
	wrongLease.LeaseGeneration++
	call("POST", canvasPath, wrongLease, token, true, 423)
	if countTasks() != priorCount {
		t.Fatal("rejected submission enqueued task")
	}
	if e = db.ORM.Exec(`CREATE FUNCTION canvas_reject_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.type = 'media_approved' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`).Error; e != nil {
		t.Fatal(e)
	}
	if e = db.ORM.Exec(`CREATE TRIGGER canvas_reject_event BEFORE INSERT ON agent_events FOR EACH ROW EXECUTE FUNCTION canvas_reject_event()`).Error; e != nil {
		t.Fatal(e)
	}
	call("POST", canvasPath, canvasDecision, token, true, 500)
	db.ORM.Exec("DROP TRIGGER canvas_reject_event ON agent_events")
	db.ORM.Exec("DROP FUNCTION canvas_reject_event()")
	if countTasks() != priorCount {
		t.Fatal("failed approval left a canvas task")
	}
	rollbackDoc, e := canvases.Get(ctx, "media-test-user", cid)
	if e != nil {
		t.Fatal(e)
	}
	for _, node := range rollbackDoc.Nodes {
		if node.ID == out1 && node.TaskID != "" {
			t.Fatal("failed approval left a canvas binding")
		}
	}
	call("POST", canvasPath, canvasDecision, token, true, 200)
	call("POST", canvasPath, canvasDecision, token, true, 200)
	if countTasks() != priorCount+1 {
		t.Fatal("canvas submission was not idempotent")
	}
	canvasRows, e = service.MediaRequests(ctx, "media-test-user", canvasRun.Run.SessionID)
	if e != nil || canvasRows[0].GenerationTaskID == nil {
		t.Fatal("missing canvas task", e)
	}
	doc, e := canvases.Get(ctx, "media-test-user", cid)
	if e != nil {
		t.Fatal(e)
	}
	var found bool
	for _, node := range doc.Nodes {
		if node.ID == out1 && node.TaskID == *canvasRows[0].GenerationTaskID {
			found = true
		}
	}
	if !found {
		t.Fatal("accepted canvas task not bound to node")
	}
	graph, e = canvases.Save(ctx, "media-test-user", cid, canvas.Batch{Access: access, BaseRevision: graph.Canvas.Revision, RequestID: "93b00000-0000-4000-8000-000000000010", Nodes: canvas.NodeBatch{Delete: []string{out1, out2}}})
	if e != nil {
		t.Fatal(e)
	}
	canvasDecision.CanvasRevision = graph.Canvas.Revision
	call("POST", "/api/v1/agent/media/"+canvasRows[1].ID+"/canvas-submit?canvasId="+cid,
		canvasDecision, token, true, 404)
	finishedCanvas := complete(canvasRows[0])
	if finishedCanvas.Status != "succeeded" {
		t.Fatal("canvas image did not archive")
	}
	doc, e = canvases.Get(ctx, "media-test-user", cid)
	if e != nil {
		t.Fatal(e)
	}
	for _, node := range doc.Nodes {
		if node.ID == out1 || node.ID == out2 {
			t.Fatal("deleted output was recreated")
		}
	}
	dynamicRows := exerciseAgentCanvasTools(t, ctx, service, canvases, cid, sourceID, access, chat.ID, selections["image"])
	for _, req := range dynamicRows {
		latest, err := canvases.Get(ctx, "media-test-user", cid)
		if err != nil {
			t.Fatal(err)
		}
		submission := agent.CanvasSubmission{Revision: req.Revision, CanvasRevision: latest.Canvas.Revision, SessionID: sid, LeaseGeneration: lease.Generation}
		accepted, err := service.SubmitCanvasMedia(ctx, "media-test-user", req.ID, submission)
		if err != nil {
			t.Fatal(err)
		}
		if task := complete(accepted); task.Status != "succeeded" {
			t.Fatal("dynamic generation failed")
		}
	}
	auto, rows := execute("video", "automatic", "模拟一个横向视频", "", 1)
	if len(rows) != 1 || rows[0].Status != "approved" {
		t.Fatalf("automatic missing: %s", mustJSON(rows))
	}
	videoTask := complete(rows[0])
	if videoTask.Status != "succeeded" || videoTask.Result == nil || videoTask.Result.ContentType != "video/mp4" {
		t.Fatalf("video failed: %s", mustJSON(videoTask))
	}
	exerciseCanvasVideoPersistence(t, ctx, db, router, media, token, other, videoTask)
	listed, err := media.List(ctx, "media-test-user", []string{videoTask.ID, imageTask.ID})
	if err != nil || len(listed) != 1 || listed[0].ID != imageTask.ID {
		t.Fatal("video leaked into image history")
	}
	call("GET", "/api/v1/image-tasks/"+videoTask.ID, nil, token, true, 404)
	call("GET", videoTask.Result.URL, nil, token, true, 200)
	call("GET", videoTask.Result.URL, nil, other, true, 404)
	req := httptest.NewRequest("GET", videoTask.Result.URL, nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
	req.Header.Set("Range", "bytes=0-15")
	out := httptest.NewRecorder()
	router.ServeHTTP(out, req)
	if out.Code != 206 || out.Body.Len() != 16 {
		t.Fatal("video seeking unsupported")
	}
	saved, _, e := service.Session(ctx, "media-test-user", auto.Run.SessionID)
	if e != nil || saved.MediaOptions.PermissionMode != "automatic" || auto.Run.MediaOptions.Video.ID != selections["video"].ID {
		t.Fatal("options not durable")
	}
	changed := lastInput
	opts := *changed.MediaOptions
	opts.PermissionMode = "manual"
	changed.MediaOptions = &opts
	if _, e = service.Accept(ctx, "media-test-user", changed); !errors.Is(e, agent.ErrConflict) {
		t.Fatalf("idempotency did not cover permission: %v", e)
	}
	_, rows = execute("image", "manual", "不需要生成", "", 1)
	n := countTasks()
	call("POST", "/api/v1/agent/media/"+rows[0].ID+"/decision", agent.MediaDecision{Revision: 1, Approve: false}, token, true, 200)
	if countTasks() != n {
		t.Fatal("denial enqueued work")
	}
	cancelled, rows := execute("image", "manual", "取消测试", "cancel", 1)
	if len(rows) != 1 || rows[0].Status != "cancelled" || cancelled.Run.Status != "cancelled" {
		t.Fatalf("cancel failed: %s %s", cancelled.Run.Status, mustJSON(rows))
	}
	call("POST", "/api/v1/agent/media/"+rows[0].ID+"/decision", decision, token, true, 409)
	_, rows = execute("image", "automatic", "ambiguous", "", 1)
	beforePosts := posts.Load()
	unknown := complete(rows[0])
	if unknown.Status != "uncertain" || posts.Load() != beforePosts+1 {
		t.Fatal("unknown POST retried")
	}
	_, rows = execute("image", "manual", "四次上限测试", "", 5)
	if len(rows) != 4 {
		t.Fatalf("request limit: %d", len(rows))
	}
	_, stale := execute("image", "manual", "模型修订测试", "", 1)
	// Valid narrowed override changes the model revision; old review cards cannot approve it.
	var published models.Published
	if e = db.ORM.First(&published, "id = ?", selections["image"].ID).Error; e != nil {
		t.Fatal(e)
	}
	if e = db.ORM.Model(&published).Update("parameter_overrides", `{"ratio":{"default":"1:1"}}`).Error; e != nil {
		t.Fatal(e)
	}
	call("POST", "/api/v1/agent/media/"+stale[0].ID+"/decision", decision, token, true, 409)
	if e = db.ORM.Model(&published).Update("parameter_overrides", `{}`).Error; e != nil {
		t.Fatal(e)
	}
	// Invalid selections are rejected before a new run can consume tokens.
	invalid := lastInput
	serial++
	invalid.RequestID = fmt.Sprintf("93a00000-0000-4000-8000-%012d", serial)
	bad := *invalid.MediaOptions
	bad.PermissionMode = "unsafe"
	invalid.MediaOptions = &bad
	if _, e = service.Accept(ctx, "media-test-user", invalid); !errors.Is(e, agent.ErrInvalid) {
		t.Fatalf("permission validation: %v", e)
	}
	// Candidate selection is frozen in the actual PostgreSQL run/session JSONB.
	secondModel, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: mediaConn.ID, TemplateID: "apimart:flux-2-pro", Name: "候选图片模型 B", Enabled: &yes})
	if err != nil {
		t.Fatal(err)
	}
	candidateCatalog, err := ms.Public(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var secondSelection agent.MediaSelection
	for _, model := range candidateCatalog {
		if model.ID == secondModel.ID {
			secondSelection = agent.MediaSelection{ID: model.ID, Revision: model.Revision}
			if model.Description == "" || model.Icon != "flux" {
				t.Fatal("missing capability presentation")
			}
		}
	}
	for _, model := range candidateCatalog {
		if model.ID == selections["image"].ID {
			selections["image"].Revision = model.Revision
		}
	}
	candidateList := []agent.MediaSelection{*selections["image"], secondSelection}
	emptyList := []agent.MediaSelection{}
	candidateOptions := agent.MediaOptions{PermissionMode: "manual", ImageModels: &candidateList, VideoModels: &emptyList}
	var chosenSkill = skills.Catalog()[0]
	candidateInput := agent.Input{RequestID: "93d00000-0000-4000-8000-000000000001", ModelID: chat.ID, ModelRevision: "chat-v1:1", Text: "选择适合的已选模型", SkillID: chosenSkill.ID, SkillRevision: chosenSkill.Revision, MediaOptions: &candidateOptions}

	var candidateRun agent.Run
	json.Unmarshal(call("POST", "/api/v1/agent/runs", candidateInput, token, true, 202).Body.Bytes(), &candidateRun)
	// Duplicate candidates and stale revisions fail without creating a run/job.
	for i, list := range [][]agent.MediaSelection{{candidateList[0], candidateList[0]}, {{ID: secondSelection.ID, Revision: "stale"}}} {
		bad := candidateInput
		bad.RequestID = fmt.Sprintf("93d00000-0000-4000-8000-%012d", i+10)
		opts := candidateOptions
		opts.ImageModels = &list
		bad.MediaOptions = &opts
		want := 400
		if i == 1 {
			want = 409
		}
		call("POST", "/api/v1/agent/runs", bad, token, true, want)
		var count int64
		db.ORM.Model(&agent.Run{}).Where("request_id = ?", bad.RequestID).Count(&count)
		if count != 0 {
			t.Fatal("invalid selection left run")
		}
	}
	// Same request/body returns one receipt; changing selection must conflict.
	call("POST", "/api/v1/agent/runs", candidateInput, token, true, 202)
	candidateReplay := candidateInput
	candidateChangedOptions := candidateOptions
	candidateChangedOptions.ImageModels = &emptyList
	candidateReplay.MediaOptions = &candidateChangedOptions
	call("POST", "/api/v1/agent/runs", candidateReplay, token, true, 409)
	// Editing public names after acceptance must not change the model data supplied to Pi.
	_, err = ms.SaveModel(ctx, secondModel.ID, models.ModelInput{Version: secondModel.Version, ConnectionID: mediaConn.ID, TemplateID: secondModel.TemplateID, Name: "候选已改名", Enabled: &yes})
	if err != nil {
		t.Fatal(err)
	}
	stage := 0
	var candidateDataSeen bool
	service.Client = &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			return nil, err
		}
		if bytes.Contains(body, []byte("候选图片模型 B")) && !bytes.Contains(body, []byte("候选已改名")) {
			candidateDataSeen = true
		}
		name := "generate_media"
		args := map[string]any{"kind": "image", "prompt": "按能力自动选模"}
		switch stage {
		case 0:
			name, args = "list_available_models", map[string]any{}
		case 1:
			args["modelId"] = selections["video"].ID // outside the image selection
		case 2: // multiple candidates require an explicit choice
		case 3:
			args["modelId"] = secondSelection.ID
		}
		stage++
		delta := map[string]any{"content": "已记录生成提案"}
		finish := "stop"
		if stage <= 4 {
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("candidate_%d", stage), "type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(args)}}}}
			finish = "tool_calls"
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sse(delta, finish)))}, nil
	})}
	priorTasks, priorPosts := countTasks(), posts.Load()
	if err := service.Execute(ctx, candidateRun.ID); err != nil {
		t.Fatal(err)
	}
	candidateDetail, err := service.Run(ctx, "media-test-user", candidateRun.ID, false)
	if err != nil || candidateDetail.Run.Status != "waiting_approval" || !candidateDataSeen {
		t.Fatal("candidate metadata did not reach runtime", candidateDetail.Run, err)
	}
	codes := map[string]bool{}
	for _, step := range candidateDetail.Steps {
		codes[step.ErrorCode] = true
	}
	if !codes["media_model_not_selected"] || !codes["media_model_choice_required"] {
		t.Fatal("selection limits not enforced", codes)
	}
	candidateRequests, err := service.MediaRequests(ctx, "media-test-user", candidateRun.SessionID)
	if err != nil || len(candidateRequests) != 1 || candidateRequests[0].ModelID != secondSelection.ID || candidateRequests[0].GenerationTaskID != nil || countTasks() != priorTasks || posts.Load() != priorPosts {
		t.Fatal("candidate generation selection failed", candidateRequests, err)
	}
	// End the pending proposal before opening a new turn in the same session.
	if _, err := service.Stop(ctx, "media-test-user", candidateRun.ID); err != nil {
		t.Fatal(err)
	}
	// The next turn removes the skill and all candidates; both persist, including [].
	follow := candidateInput
	follow.RequestID = "93d00000-0000-4000-8000-000000000002"
	follow.SessionID, follow.ExpectedRevision = candidateRun.SessionID, 1
	follow.SkillID, follow.SkillRevision = "", ""
	disabled := candidateOptions
	disabled.ImageModels = &emptyList
	// A legacy value cannot bypass the explicit empty candidate list.
	disabled.Image = selections["image"]
	follow.MediaOptions = &disabled
	var followRun agent.Run
	json.Unmarshal(call("POST", "/api/v1/agent/runs", follow, token, true, 202).Body.Bytes(), &followRun)
	var persisted agent.Run
	if err := db.ORM.First(&persisted, "id = ?", followRun.ID).Error; err != nil {
		t.Fatal(err)
	}
	var persistedSession agent.Session
	if err := db.ORM.First(&persistedSession, "id = ?", followRun.SessionID).Error; err != nil {
		t.Fatal(err)
	}
	if persisted.SkillID != "" || persistedSession.SkillID != "" || persisted.MediaOptions.ImageModels == nil || len(*persisted.MediaOptions.ImageModels) != 0 || persistedSession.MediaOptions.ImageModels == nil {
		t.Fatal("skill removal or explicit empty selection not saved")
	}
	persisted = agent.Run{}
	if err := db.ORM.First(&persisted, "id = ?", candidateRun.ID).Error; err != nil {
		t.Fatal(err)
	}
	if persisted.SkillID != chosenSkill.ID || len(*persisted.MediaOptions.ImageModels) != 2 {
		t.Fatal("previous run changed")
	}
	stage = 1
	if err := service.Execute(ctx, followRun.ID); err != nil {
		t.Fatal(err)
	}
	candidateRequests, _ = service.MediaRequests(ctx, "media-test-user", candidateRun.SessionID)
	if len(candidateRequests) != 1 || countTasks() != priorTasks || posts.Load() != priorPosts {
		t.Fatal("deselected model executed")
	}
	call("GET", "/api/v1/agent/sessions/"+candidateRun.SessionID, nil, other, true, 404)
	// The Agent catalog admits enabled Chat Completions channels, excluding native adapters and hidden models.
	otherConfig := models.ChatConfig{CompatibilityProfile: "openai-chat-v1", MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &maxTokens, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	otherUpstream := "other-fixture"
	if _, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, TemplateID: models.ChatTemplateID, Name: "其他推理模型", Enabled: &yes, UpstreamModel: &otherUpstream, ChatConfig: &otherConfig}); err != nil {
		t.Fatal(err)
	}
	chatCatalog := call("GET", "/api/v1/agent/models", nil, token, true, 200).Body.String()
	if !strings.Contains(chatCatalog, chat.ID) || !strings.Contains(chatCatalog, "其他推理模型") ||
		strings.Contains(chatCatalog, otherUpstream) {
		t.Fatal("Agent catalog missing compatible model or exposing raw upstream ID")
	}
	t.Run("user reasoning strength", func(t *testing.T) {
		exerciseAgentReasoning(t, ctx, service, conn.ID, token, other, call)
	})
	t.Run("skill uploads question generation and canvas save", func(t *testing.T) {
		exerciseAgentContinuations(t, ctx, service, canvases, router, accounts, token, other, chat.ID, selections["image"], pic.Bytes())
	})
	// Each subtest must also work when selected individually.
	if err := service.Queue.Start(ctx); err != nil {
		t.Fatal(err)
	}
	t.Run("atomic concurrent media batch", func(t *testing.T) {
		exerciseMediaBatch(t, ctx, service, canvases, router, accounts, token, other, chat.ID, selections["image"], &batchStarted)
	})
	t.Run("packaging selection generation", func(t *testing.T) {
		exercisePackagingSelection(t, ctx, service, canvases, router, accounts,
			token, other, chat.ID, selections["image"])
	})
	t.Run("canvas directory pages", func(t *testing.T) {
		exerciseCanvasReadPages(t, ctx, service, canvases, chat.ID)
	})
	t.Run("single output followup", func(t *testing.T) {
		for _, mode := range []string{"redo", "revise", "retry"} {
			t.Run(mode, func(t *testing.T) {
				exerciseMediaFollowup(t, ctx, service, canvases, chat.ID, selections["image"], mode)
			})
		}
	})
	if os.Getenv("AGENT_UI_FIXTURE") != "" {
		if _, e = canvases.Create(ctx, "media-test-user", "a6e00000-0000-4000-8000-000000000001", "Agent 媒体模拟验收"); e != nil {
			t.Fatal(e)
		}
		config := *chat.ChatConfig
		config.AllowedReasoningEfforts = []string{"low", "high"}
		if _, e = ms.SaveModel(ctx, chat.ID, models.ModelInput{
			Version: chat.Version, ConnectionID: conn.ID, TemplateID: models.ChatTemplateID,
			Name: chat.Name, Enabled: &yes, ChatConfig: &config,
		}); e != nil {
			t.Fatal(e)
		}
		// Stateless fixture: stage is derived from tool receipts in the current turn.
		service.Client = &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
			var body struct {
				Messages []struct {
					Role    string `json:"role"`
					Content any    `json:"content"`
				} `json:"messages"`
			}
			if e := json.NewDecoder(r.Body).Decode(&body); e != nil {
				return nil, e
			}

			userIndex := len(body.Messages) - 1
			for userIndex >= 0 && body.Messages[userIndex].Role != "user" {
				userIndex--
			}
			prompt := fmt.Sprint(body.Messages[userIndex].Content)
			stage := 0
			for _, m := range body.Messages[userIndex+1:] {
				if m.Role == "tool" {
					stage++
				}
			}
			delta := map[string]any{"content": "画布操作已记录，图片状态由画布持续更新。"}
			finish := "stop"
			name := ""
			var args any = map[string]any{}
			var active agent.Run
			if err := db.ORM.Where("user_id = ? AND status = 'running'", "media-test-user").Order("created_at DESC").First(&active).Error; err != nil {
				return nil, err
			}
			if active.MediaOptions.Context != nil {
				doc, err := canvases.Get(ctx, "media-test-user", active.MediaOptions.Context.CanvasID)
				if err != nil {
					return nil, err
				}
				if strings.Contains(prompt, "累计读取验收") {
					if stage < 2 {
						name, args = "canvas_get_state", map[string]any{"offset": stage * 100}
					}
				} else if strings.Contains(prompt, "包装选项验收") {
					name, args, err = packagingFixtureAction(ctx, service, active, stage)
					if err != nil {
						return nil, err
					}
				} else if strings.Contains(prompt, "提问布局验收") {
					if stage == 0 {
						name = "request_user_input"
						args = map[string]any{"questions": []any{
							map[string]any{"id": "usage", "title": "这张图是什么用途？（决定评价标准，比如电商主图看构图留白，海报看信息层级）", "multiple": false, "allowCustom": true, "options": []any{
								map[string]any{"id": "product", "label": "电商图 / 商品图"},
								map[string]any{"id": "poster", "label": "海报 / 广告图（含文字）"},
								map[string]any{"id": "concept", "label": "概念图 / 插画 / 角色"},
								map[string]any{"id": "photo", "label": "摄影作品 / 实拍"},
								map[string]any{"id": "prompt", "label": "AI 生成测试图，想优化提示词"},
							}},
							map[string]any{"id": "focus", "title": "希望重点检查哪些方面？", "multiple": true, "allowCustom": true, "options": []any{
								map[string]any{"id": "layout", "label": "构图与留白"},
								map[string]any{"id": "type", "label": "文字与信息层级"},
							}},
						}}
					}
				} else if strings.Contains(prompt, "流程验收") {
					name, args, err = agentFlowFixtureAction(ctx, service, canvases, active, stage)
					if err != nil {
						return nil, err
					}
				} else if strings.Contains(prompt, "批量验收") {
					if stage == 0 {
						name = "canvas_get_state"
					}
					if stage == 1 {
						items := []any{}
						for i := 0; i < 4; i++ {
							item := map[string]any{"kind": "image", "prompt": fmt.Sprintf("商品套图场景 %d，保持商品身份和光线一致", i+1)}
							if active.MediaOptions.ImageModels != nil && len(*active.MediaOptions.ImageModels) > 0 {
								item["modelId"] = (*active.MediaOptions.ImageModels)[0].ID
							}
							items = append(items, item)
						}
						name, args = "generate_media_batch", map[string]any{"items": items}
					}
				} else if stage == 0 {
					name = "canvas_get_state"
				} else if strings.Contains(prompt, "修改") {
					if stage == 1 {
						name = "canvas_apply_ops"
						ops := []any{map[string]any{"type": "add_node", "nodeType": "text", "name": "商品说明", "content": "商品说明已由 Agent 修改"}}
						for _, n := range doc.Nodes {
							if n.Type == "text" {
								ops = []any{map[string]any{"type": "update_node", "nodeId": n.ID, "content": "商品说明已由 Agent 修改"}}
								break
							}
						}
						args = map[string]any{"revision": doc.Canvas.Revision, "operations": ops}
					} else if stage == 2 {
						for _, n := range doc.Nodes {
							if n.Type == "text" {
								name = "canvas_read_text"
								args = map[string]any{"nodeId": n.ID}
								break
							}
						}
					}
				} else if strings.Contains(prompt, "只排列") {
					if stage == 1 {
						name = "canvas_arrange_nodes"
						args = map[string]any{"revision": doc.Canvas.Revision, "nodeIds": active.MediaOptions.Context.SelectedNodeIDs, "layout": "horizontal"}
					}
				} else {
					count := 3
					if strings.Contains(prompt, "两张") {
						count = 2
					}
					if strings.Contains(prompt, "一张") {
						count = 1
					}
					if strings.Contains(prompt, "四张") {
						count = 4
					}
					if stage <= count {
						name = "generate_media"
						args = map[string]any{"kind": "image", "prompt": fmt.Sprintf("%s #%d", prompt, stage)}
						if active.MediaOptions.ImageModels != nil && len(*active.MediaOptions.ImageModels) > 0 {
							args.(map[string]any)["modelId"] = (*active.MediaOptions.ImageModels)[0].ID
						}
					} else if stage == count+1 {
						name = "canvas_get_state"
					} else if stage == count+2 {
						rows, err := service.MediaRequests(ctx, "media-test-user", active.SessionID)
						if err != nil {
							return nil, err
						}
						ids := []string{}
						for _, row := range rows {
							if row.RunID == active.ID && row.CanvasNodeID != nil {
								ids = append(ids, *row.CanvasNodeID)
							}
						}
						name = "canvas_arrange_nodes"
						args = map[string]any{"revision": doc.Canvas.Revision, "nodeIds": ids, "layout": "grid"}
					}
				}
			}
			if name != "" {
				delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("ui_%d", time.Now().UnixNano()), "type": "function", "function": map[string]any{"name": name, "arguments": mustJSON(args)}}}}
				finish = "tool_calls"
			}

			// Public response content for checking inline node references and follow-up actions
			// in the opt-in browser fixture, using the actual authorized canvas rows.
			response := "并保存到画布。"
			if name == "" && active.MediaOptions.Context != nil && active.MediaOptions.Context.CanvasID != "" {
				rows, err := service.MediaRequests(ctx, active.UserID, active.SessionID)
				if err != nil {
					return nil, err
				}
				response += "\n\n**当前进展**\n"
				for _, row := range rows {
					if row.RunID == active.ID && row.CanvasNodeID != nil {
						response += fmt.Sprintf("\n- 已保存：@[node: %s]", *row.CanvasNodeID)
					}
				}
				response += "\n\n接下来您可以选择：\n\n1. 查看并对比成片效果\n2. 调整画面构图\n3. 继续制作一组商品图"
			}

			reader, writer := io.Pipe()
			go func() {
				defer writer.Close()
				emit := func(d any, f any) {
					_, _ = fmt.Fprintf(writer, "data: %s\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": d, "finish_reason": f}}}))
				}
				time.Sleep(300 * time.Millisecond)
				emit(map[string]any{"reasoning_content": "先核对当前画布和任务状态，再继续执行；已完成的生成不会重复提交。"}, nil)
				if name != "" {
					if stage == 0 {
						emit(map[string]any{"content": "我会先查看画布中的素材，再处理这次请求。"}, nil)
					} else if name == "generate_media_batch" {
						emit(map[string]any{"content": "接下来准备四张不同场景的商品图，整组一起确认。"}, nil)
					} else if name == "canvas_apply_ops" {
						emit(map[string]any{"content": "接下来更新商品说明，再核对保存的正文。"}, nil)
					}
					emit(delta, nil)
				} else if strings.Contains(prompt, "累计读取验收") {
					emit(map[string]any{"content": "已读取全部画布节点。"}, nil)
				} else if strings.Contains(prompt, "提问布局验收") {
					emit(map[string]any{"content": "已收到用途和检查重点。"}, nil)
				} else {
					emit(map[string]any{"content": "图片已生成"}, nil)
					time.Sleep(800 * time.Millisecond)
					emit(map[string]any{"content": response}, nil)
				}
				emit(map[string]any{}, finish)
				_, _ = io.WriteString(writer, "data: [DONE]\n\n")
			}()
			return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: reader}, nil
		})}
		serveAgentUIFixture(t, router)
	}
}

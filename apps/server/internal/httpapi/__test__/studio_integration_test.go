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
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	studioapi "opengencanvas.local/server/internal/httpapi/studio"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/studio"
)

const studioFixtureSource = `const scene=new THREE.Scene();const box=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({color:'#a8b8c8'}));box.position.y=.5;box.name='Cube';box.userData.studioId='cube';scene.add(box);const camera=new THREE.PerspectiveCamera(45,16/9,.01,100);camera.position.set(3,2,5);camera.lookAt(0,.5,0);camera.name='Camera';camera.userData.studioId='camera';scene.add(camera);const clip=new THREE.AnimationClip('Spin',1,[new THREE.QuaternionKeyframeTrack('Cube.quaternion',[0,.5,1],[0,0,0,1,0,1,0,0,0,0,0,-1])]);return {scene,animations:[clip]}`

func TestStudioIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	timeout := 120 * time.Second
	if os.Getenv("STUDIO_BROWSER_TEST") != "" {
		timeout = 45 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	must(database.Migrate(ctx, db))
	password := "Studio test fixture 123!"
	hash, e := auth.HashPassword(password)
	must(e)
	for _, user := range []string{"studio-owner", "studio-other"} {
		must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: hash, Role: "user"}).Error)
	}
	must(db.ORM.Create(&auth.User{ID: "studio-admin", Email: "studio-admin@example.test", PasswordHash: hash, Role: "admin"}).Error)
	accounts := auth.New(db.ORM, "http://127.0.0.1:3138", nil)
	_, token, e := accounts.Login(ctx, "studio-owner@example.test", password)
	must(e)
	_, other, e := accounts.Login(ctx, "studio-other@example.test", password)
	must(e)
	modelService, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{58}, 32)))
	must(e)
	enabled := true
	conn, e := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Studio fixture", Provider: "openai-compatible", BaseURL: "https://api.deepseek.com/v1", APIKey: "studio-fixture-secret", Enabled: &enabled})
	must(e)
	window, output := 1000000, 131072
	upstream := "deepseek-v4.1-flash"
	config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens", IncludeUsage: true, ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, e := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, TemplateID: models.ChatTemplateID, Name: "Studio fixture model", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	must(e)
	publishScenarioModel(t, modelService, model.ID)
	runtime, _ := filepath.Abs("../../../../agent-runtime/dist/index.js")
	service, e := agent.New(db, modelService, "node", runtime, "")
	must(e)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, e := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "agents", Register: service.Register})
	must(e)
	service.Queue = queue
	store, e := storage.NewLocal(t.TempDir())
	must(e)
	studios := &studio.Service{DB: db.ORM, Storage: store,
		Sandbox: studio.Sandbox{Docker: "docker", Image: "opengencanvas-scene-runtime:local"}}
	service.Studios = studios
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	registerModelRoutes(router, accounts, modelService)
	agentapi.Register(router, accounts, service)
	studioapi.Register(router, accounts, studios, service)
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
			t.Fatalf("%s %s: %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	id := studio.NewID()
	base := "/api/v1/studios/" + id
	request("PUT", base, map[string]string{"name": "Studio integration"}, token, 201)
	request("GET", base, nil, "", 401)
	request("GET", base, nil, other, 404)
	doc := studio.EmptyDocument()
	input := studio.SaveInput{RequestID: studio.NewID(), BaseRevision: 0, Name: "Saved", Document: doc}
	request("PATCH", base, input, other, 404)
	must(db.ORM.Exec(`CREATE FUNCTION studio_receipt_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'studio test rollback'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER studio_receipt_failure BEFORE INSERT ON studio_receipts FOR EACH ROW EXECUTE FUNCTION studio_receipt_failure()`).Error)
	request("PATCH", base, input, token, 500)
	var detail studio.Detail
	must(json.Unmarshal(request("GET", base, nil, token, 200), &detail))
	if detail.Project.Revision != 0 {
		t.Fatal("partial save committed")
	}
	must(db.ORM.Exec(`DROP TRIGGER studio_receipt_failure ON studio_receipts`).Error)
	request("PATCH", base, input, token, 200)
	request("PATCH", base, input, token, 200)
	input.Name = "tampered"
	request("PATCH", base, input, token, 409)
	input.RequestID = studio.NewID()
	request("PATCH", base, input, token, 409)
	input.BaseRevision = 1
	// A scene build archives bytes but never changes the project document.
	var built studio.BuildResult
	must(json.Unmarshal(request("POST", base+"/build", map[string]any{"requestId": studio.NewID(), "baseRevision": 1, "source": studioFixtureSource}, token, 200), &built))
	request("GET", built.Asset.URL, nil, other, 404)
	data := request("GET", built.Asset.URL, nil, token, 200)
	if _, e = studio.InspectGLB(data); e != nil {
		t.Fatal(e)
	}
	must(json.Unmarshal(request("GET", base, nil, token, 200), &detail))
	if detail.Project.Revision != 1 {
		t.Fatal("build saved project")
	}
	input.Document.BaseAssetID = built.Asset.ID
	request("PATCH", base, input, token, 200)
	foreign := studio.NewID()
	request("PUT", "/api/v1/studios/"+foreign, map[string]string{"name": "Foreign"}, other, 201)
	request("PATCH", "/api/v1/studios/"+foreign, studio.SaveInput{RequestID: studio.NewID(), BaseRevision: 0, Name: "Foreign", Document: input.Document}, other, 404)
	t.Run("concurrent CAS", func(t *testing.T) {
		p, e := studios.Create(ctx, "studio-owner", studio.NewID(), "Concurrent")
		must(e)
		var wait sync.WaitGroup
		start := make(chan struct{})
		results := make(chan error, 2)
		for i := 0; i < 2; i++ {
			wait.Add(1)
			go func() {
				defer wait.Done()
				<-start
				_, e := studios.Save(ctx, "studio-owner", p.ID, studio.SaveInput{RequestID: studio.NewID(), Name: "Winner", Document: studio.EmptyDocument()})
				results <- e
			}()
		}
		close(start)
		wait.Wait()
		close(results)
		success, conflict := 0, 0
		for e := range results {
			if e == nil {
				success++
			} else if errors.Is(e, studio.ErrConflict) {
				conflict++
			} else {
				t.Fatal(e)
			}
		}
		if success != 1 || conflict != 1 {
			t.Fatal("CAS race", success, conflict)
		}
		must(studios.Delete(ctx, "studio-owner", p.ID, 1))
		if _, e = studios.Get(ctx, "studio-owner", p.ID); !errors.Is(e, studio.ErrNotFound) {
			t.Fatal("deleted project accessible")
		}
	})
	var calls atomic.Int64
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		calls.Add(1)
		raw, _ := io.ReadAll(req.Body)
		var body struct {
			MaxTokens int               `json:"max_tokens"`
			Thinking  map[string]string `json:"thinking"`
			Tools     []struct {
				Function struct {
					Name string `json:"name"`
				} `json:"function"`
			} `json:"tools"`
			Messages []map[string]json.RawMessage `json:"messages"`
		}
		must(json.Unmarshal(raw, &body))
		if body.MaxTokens != 32768 || body.Thinking["type"] != "disabled" {
			t.Fatalf("scene request used wrong frozen output settings: %d %v", body.MaxTokens, body.Thinking)
		}
		if len(body.Tools) != 3 {
			t.Fatal("wrong studio tool scope")
		}
		last, count := -1, 0
		userText := ""
		for i, m := range body.Messages {
			if string(m["role"]) == `"user"` {
				last = i
				userText = string(m["content"])
			}
		}
		revision := int64(2)
		frozenDocument := studio.EmptyDocument()
		for _, m := range body.Messages[last+1:] {
			if string(m["role"]) == `"tool"` {
				count++
				var text string
				_ = json.Unmarshal(m["content"], &text)
				var value struct {
					Details struct {
						BaseRevision *int64          `json:"baseRevision"`
						Document     studio.Document `json:"document"`
					} `json:"details"`
				}
				_ = json.Unmarshal([]byte(text), &value)
				if value.Details.BaseRevision == nil {
					_ = json.Unmarshal([]byte(text), &value.Details)
				}
				if value.Details.BaseRevision != nil {
					revision = *value.Details.BaseRevision
					frozenDocument = value.Details.Document
				}
			}
		}
		delta := map[string]any{}
		finish := "stop"
		if count < 2 {
			name, args := "studio_read_scene", `{}`
			if count == 1 {
				name = "studio_build_scene"
				b, _ := json.Marshal(map[string]any{"source": studioFixtureSource, "baseRevision": revision, "cameraPlanJson": `{"framing":"free","shots":[{"id":"opening","cameraId":"camera","name":"Opening","motion":"hold","position":[3,2,5],"lookAt":[0,0.5,0],"duration":1}]}`})
				if strings.Contains(userText, "manual-edit") {
					name = "studio_edit_scene"
					frozenDocument.Overrides = []studio.Override{{ID: "base/cube", Name: "Cube", Visible: true, Transform: studio.Transform{Position: studio.Vec3{3, .5, 0}, Rotation: studio.Vec3{0, 0, 0}, Scale: studio.Vec3{1, 1, 1}}}}
					doc, _ := json.Marshal(frozenDocument)
					b, _ = json.Marshal(map[string]any{"documentJson": string(doc), "baseRevision": revision})
				}
				args = string(b)
				if strings.Contains(userText, "truncated-source") {
					args = `{"source":"const scene=new THREE.Scene()`
				}
			}
			delta["tool_calls"] = []any{map[string]any{"index": 0, "id": fmt.Sprintf("studio-%d", count), "type": "function", "function": map[string]any{"name": name, "arguments": args}}}
			finish = "tool_calls"
			if count == 1 && strings.Contains(userText, "truncated-source") {
				finish = "length"
			}
		} else {
			delta["content"] = "场景已构建，可预览。"
		}
		stream := fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": nil}}}), mustJSON(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finish}}, "usage": map[string]int{"prompt_tokens": 100, "completion_tokens": 80, "total_tokens": 180}}))
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(stream)), Header: http.Header{"Content-Type": []string{"text/event-stream"}}}, nil
	})}
	runInput := agent.Input{RequestID: studio.NewID(), ModelID: model.ID, ModelRevision: "chat-v1:1", Studio: &agent.StudioInput{ProjectID: id, ProjectRevision: 2, Prompt: "创建一个旋转方体"}}
	request("POST", "/api/v1/agent/runs", runInput, other, 404)
	image := studios.Sandbox.Image
	studios.Sandbox.Image = "opengencanvas-no-such-scene-image:test"
	request("POST", "/api/v1/agent/runs", runInput, token, 503)
	studios.Sandbox.Image = image
	must(db.ORM.Exec(`CREATE FUNCTION studio_queue_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'studio queue rollback'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER studio_queue_failure BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION studio_queue_failure()`).Error)
	request("POST", "/api/v1/agent/runs", runInput, token, 500)
	for _, table := range []string{"agent_runs", "agent_sessions", "river_job"} {
		var count int64
		must(db.ORM.Table(table).Count(&count).Error)
		if count != 0 {
			t.Fatal("partial admission", table, count)
		}
	}
	must(db.ORM.Exec(`DROP TRIGGER studio_queue_failure ON river_job`).Error)
	var run agent.Run
	must(json.Unmarshal(request("POST", "/api/v1/agent/runs", runInput, token, 202), &run))
	request("POST", "/api/v1/agent/runs", runInput, token, 202)
	settings := &platform.Service{DB: db.ORM}
	policyBefore, e := settings.Get(ctx)
	must(e)
	if policyBefore.Policy.Task.AgentOutputTokens != 4096 || policyBefore.Policy.Task.StudioOutputTokens != 32768 {
		t.Fatal("migration/defaults changed ordinary budget or omitted studio budget")
	}
	draft := policyBefore
	draft.Policy.Task.StudioOutputTokens = 8192
	if _, e = settings.Update(ctx, "studio-owner", draft); !errors.Is(e, platform.ErrForbidden) {
		t.Fatal("user could change runtime policy")
	}
	_, e = settings.Update(ctx, "studio-admin", draft)
	must(e)
	if _, e = settings.Update(ctx, "studio-admin", draft); !errors.Is(e, platform.ErrConflict) {
		t.Fatal("stale policy write accepted")
	}
	for i := 0; i < 6; i++ {
		must(service.Execute(ctx, run.ID))
		var row agent.Run
		must(db.ORM.First(&row, "id=?", run.ID).Error)
		if row.Status == "succeeded" {
			break
		}
	}
	result, e := service.Run(ctx, "studio-owner", run.ID, false)
	must(e)
	if result.Run.Status != "succeeded" {
		t.Fatalf("agent failed: %s %s", result.Run.Status, result.Run.ErrorCode)
	}
	found := false
	for _, step := range result.Steps {
		if step.Name == "studio_build_scene" && step.Outcome == "success" {
			found = true
		}
	}
	if !found {
		for _, step := range result.Steps {
			t.Logf("scene step: %s %s %s", step.Name, step.Outcome, step.ErrorCode)
		}
		t.Fatal("no built scene receipt")
	}
	if calls.Load() != 3 {
		t.Fatal("unexpected provider request count", calls.Load())
	}
	// The accepted task kept 32768 even after an administrator reduced the live cap.
	currentPolicy, e := settings.Get(ctx)
	must(e)
	currentPolicy.Policy.Task.StudioOutputTokens = 32768
	_, e = settings.Update(ctx, "studio-admin", currentPolicy)
	must(e)
	must(json.Unmarshal(request("GET", base, nil, token, 200), &detail))
	if detail.Project.Revision != 2 {
		t.Fatal("worker changed project")
	}
	request("GET", base+"/conversation", nil, other, 404)
	conversation := request("GET", base+"/conversation", nil, token, 200)
	if bytes.Contains(conversation, []byte("fixture-secret")) || bytes.Contains(conversation, []byte("sandboxImage")) {
		t.Fatal("private execution leaked")
	}
	t.Run("typed edits prepare and preserve GLB", func(t *testing.T) {
		edited := runInput
		edited.RequestID = studio.NewID()
		copy := *runInput.Studio
		copy.Prompt = "manual-edit"
		edited.Studio = &copy
		var next agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", edited, token, 202), &next))
		for i := 0; i < 6; i++ {
			must(service.Execute(ctx, next.ID))
			var current agent.Run
			must(db.ORM.First(&current, "id=?", next.ID).Error)
			if current.Status == "succeeded" {
				break
			}
		}
		result, e := service.Run(ctx, "studio-owner", next.ID, false)
		must(e)
		if result.Run.Status != "succeeded" {
			t.Fatal("edit run failed", result.Run.ErrorCode)
		}
		prepared := false
		for _, step := range result.Steps {
			if step.Name == "studio_edit_scene" && step.Outcome == "success" {
				prepared = true
				var output struct {
					Details struct {
						Document studio.Document `json:"document"`
					} `json:"details"`
				}
				must(json.Unmarshal(step.Result, &output))
				if output.Details.Document.BaseAssetID != built.Asset.ID || len(output.Details.Document.Overrides) != 1 || output.Details.Document.Overrides[0].Position[0] != 3 {
					t.Fatal("invalid typed edit")
				}
			}
		}
		if !prepared {
			t.Fatal("no typed edit receipt")
		}
		must(json.Unmarshal(request("GET", base, nil, token, 200), &detail))
		if detail.Project.Revision != 2 {
			t.Fatal("edit tool wrote project")
		}
	})
	t.Run("truncated source stays failed without automatic model retry", func(t *testing.T) {
		var assetsBefore int64
		must(db.ORM.Model(&studio.Asset{}).Where("project_id=?", id).Count(&assetsBefore).Error)
		input := runInput
		input.RequestID = studio.NewID()
		source := *runInput.Studio
		source.Prompt = "truncated-source"
		input.Studio = &source
		var task agent.Run
		must(json.Unmarshal(request("POST", "/api/v1/agent/runs", input, token, 202), &task))
		before := calls.Load()
		for i := 0; i < 4; i++ {
			must(service.Execute(ctx, task.ID))
		}
		result, e := service.Run(ctx, "studio-owner", task.ID, false)
		must(e)
		if result.Run.Status != "failed" || result.Run.ErrorCode != "agent_output_limit" || calls.Load() != before+2 {
			t.Fatal("truncated code applied or provider POST automatically retried", result.Run.Status, result.Run.ErrorCode, calls.Load()-before)
		}
		var assetsAfter int64
		must(db.ORM.Model(&studio.Asset{}).Where("project_id=?", id).Count(&assetsAfter).Error)
		if assetsAfter != assetsBefore {
			t.Fatal("partial source created an asset")
		}
	})
	if os.Getenv("STUDIO_BROWSER_TEST") != "" {
		listener, e := net.Listen("tcp", "127.0.0.1:18203")
		must(e)
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go func() { _ = server.Serve(listener) }()
		must(queue.Start(ctx))
		defer queue.Stop(context.Background())
		t.Log("STUDIO_BROWSER_READY", id)
		for {
			select {
			case <-ctx.Done():
				return
			case <-time.After(500 * time.Millisecond):
				if _, e := os.Stat(os.Getenv("STUDIO_BROWSER_STOP")); e == nil {
					return
				}
			}
		}
	}
	request("DELETE", base, map[string]int64{"revision": 1}, token, 409)
	request("DELETE", base, map[string]int64{"revision": 2}, token, 204)
	request("GET", built.Asset.URL, nil, token, 404)
}

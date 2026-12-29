package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
)

func exerciseCanvasVideoPersistence(t *testing.T, ctx context.Context, db *database.DB, r *gin.Engine, media *generation.Service, user, other string, finished generation.Task) {
	t.Helper()
	old := media.Canvases
	media.Canvases = canvas.New(db.ORM)
	defer func() { media.Canvases = old }()
	request := func(method, path string, input any, token string, want int) []byte {
		t.Helper()
		raw, _ := json.Marshal(input)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		req.Header.Set("Origin", "http://127.0.0.1:3031")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", "application/json")
		out := httptest.NewRecorder()
		r.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	id := "aba00000-0000-4000-8000-000000000001"
	base := "/api/v1/canvases/" + id
	request("PUT", base, map[string]string{"name": "Video persistence"}, user, 201)
	var lease canvas.Lease
	session := "aba00000-0000-4000-8000-000000000002"
	json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: session}, user, 200), &lease)
	node := canvas.Node{ID: "aba00000-0000-4000-8000-000000000003", Type: "video", SchemaVersion: 1, Name: "Video", Size: canvas.Size{Width: 480, Height: 270}, TaskID: finished.ID, Data: canvas.Data{Prompt: "canvas video", AssetID: finished.Result.ID, Generation: &canvas.Generation{ModelID: finished.ModelID, TemplateRevision: finished.TemplateRevision, Parameters: finished.Parameters, Drafts: map[string]map[string]any{}}}}
	x, y, brightness, diffusion, strength := 23, 61, 80, 45, 72
	node.Data.CinemaLook = &canvas.CinemaLook{
		Video: &canvas.CinemaVideo{Genre: "Drama", Camera: "35mm Film", Lights: []canvas.CinemaLight{
			{Direction: "left", X: &x, Y: &y, Color: "#ffccaa", Brightness: &brightness, Diffusion: &diffusion},
			{Color: "#ffddcc", Brightness: &diffusion, Diffusion: &brightness},
		}},
		Palette: &canvas.CinemaPalette{Strength: &strength, Name: "自定义配色", Colors: []string{"#123456", "#abcdef"}},
		Style:   "3D动画风",
	}
	batch := canvas.Batch{Access: canvas.Access{SessionID: session, Generation: lease.Generation}, RequestID: "aba00000-0000-4000-8000-000000000004", Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}}
	var saved canvas.BatchResult
	json.Unmarshal(request("POST", base+"/batch", batch, user, 200), &saved)
	request("POST", base+"/batch", batch, user, 200)
	var doc canvas.Document
	json.Unmarshal(request("GET", base, nil, user, 200), &doc)
	if doc.Canvas.Revision != 1 || len(doc.Nodes) != 1 || doc.Nodes[0].Result == nil || doc.Nodes[0].Result.ContentType != "video/mp4" {
		t.Fatal("video did not survive authoritative reload")
	}
	if p := doc.Nodes[0].Data.CinemaLook; p == nil || p.Palette == nil || p.Video == nil ||
		p.Video.Genre != "Drama" || p.Video.Camera != "35mm Film" || len(p.Video.Lights) != 2 ||
		p.Video.Lights[1].Color != "#ffddcc" || p.Video.Lights[1].Direction != "" ||
		p.Video.Lights[1].X != nil || p.Video.Lights[1].Y != nil ||
		p.Video.Lights[0].X == nil || *p.Video.Lights[0].X != x ||
		p.Video.Lights[0].Y == nil || *p.Video.Lights[0].Y != y ||
		p.Palette.Strength == nil || *p.Palette.Strength != strength ||
		p.Palette.Name != "自定义配色" || len(p.Palette.Colors) != 2 || p.Style != "3D动画风" {
		t.Fatal("cinema look did not survive authoritative reload")
	}
	request("GET", base, nil, other, 404)
	var refs int64
	if err := db.ORM.Table("canvas_node_video_assets").Where("canvas_id = ?", id).Count(&refs).Error; err != nil || refs != 1 {
		t.Fatal("missing video reference index", err)
	}
	input := generation.Input{
		CanvasID:         id,
		CanvasRevision:   1,
		SessionID:        session,
		LeaseGeneration:  lease.Generation,
		RequestID:        "aba00000-0000-4000-8000-000000000005",
		NodeID:           node.ID,
		ModelID:          finished.ModelID,
		TemplateRevision: finished.TemplateRevision,
		Prompt: node.Data.Prompt + "\n\n剧情片，用人物表情和细微动作推进情节。\n\n35mm 胶片，细腻颗粒与柔和的高光过渡。" +
			"\n\n灯光 1：#ffccaa，亮度 80%，漫射 45%。\n\n灯光 2：#ffddcc，亮度 45%，漫射 80%。" +
			"\n\n配色：自定义配色（#123456、#abcdef），强度 72%\n\n画面风格：3D动画风",
		Parameters:    finished.Parameters,
		InputAssetIDs: []string{},
	}
	request("POST", "/api/v1/video-tasks", input, other, 404)
	request("POST", "/api/v1/image-tasks", input, user, 409)
	var task generation.Task
	json.Unmarshal(request("POST", "/api/v1/video-tasks", input, user, 201), &task)
	wantPrompt := input.Prompt + "。保持清晰的主体轮廓和分明的前中后景，用柔和的面光与轮廓光塑造体积。呈现圆润的立体造型、细腻的材质高光与自然的接触阴影。"
	if task.Prompt != wantPrompt {
		t.Fatalf("video task did not expand the old client prompt with the selected palette: %q", task.Prompt)
	}
	var retry generation.Task
	json.Unmarshal(request("POST", "/api/v1/video-tasks", input, user, 201), &retry)
	if task.ID != retry.ID || task.Kind != "video" {
		t.Fatal("video idempotency failed")
	}
	request("GET", "/api/v1/video-tasks/"+task.ID, nil, other, 404)
	// A takeover prevents stale pages from accepting new paid work.
	var next canvas.Lease
	json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: "aba00000-0000-4000-8000-000000000006", Takeover: true}, user, 200), &next)
	input.RequestID = "aba00000-0000-4000-8000-000000000007"
	request("POST", "/api/v1/video-tasks", input, user, 423)
	var count int64
	db.ORM.Model(&generation.Task{}).Where("request_id = ?", input.RequestID).Count(&count)
	if count != 0 {
		t.Fatal("stale lease left a task")
	}
	worker := &generation.Worker{Service: media}
	for i := 0; i < 4; i++ {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	completed, err := media.Get(ctx, "media-test-user", task.ID)
	if err != nil || completed.Status != "succeeded" || completed.Result == nil {
		t.Fatal("canvas video execution did not archive", err)
	}
	// Worker completion never changes the saved node JSON or its revision.
	json.Unmarshal(request("GET", base, nil, user, 200), &doc)
	if doc.Canvas.Revision != 1 || doc.Nodes[0].Data.AssetID != finished.Result.ID || doc.Nodes[0].TaskID != task.ID {
		t.Fatal("worker overwrote canvas draft")
	}
	// Persist the completed result through the normal versioned save boundary.
	changed := node.Data
	changed.AssetID = completed.Result.ID
	b := canvas.Batch{Access: canvas.Access{SessionID: "aba00000-0000-4000-8000-000000000006", Generation: next.Generation}, BaseRevision: 1, RequestID: "aba00000-0000-4000-8000-000000000008", Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &changed}}}}}
	request("POST", base+"/batch", b, user, 200)
	json.Unmarshal(request("GET", base, nil, user, 200), &doc)
	if doc.Canvas.Revision != 2 || doc.Nodes[0].Result.ID != completed.Result.ID {
		t.Fatal("saved video result not restored")
	}
	// Source-video-only models use owned asset IDs and a task-scoped public delivery token.
	yes := true
	editModel, err := media.Models.SaveModel(ctx, "", models.ModelInput{ConnectionID: finished.ConnectionID, TemplateID: "apimart:wan2.7-videoedit", Enabled: &yes})
	if err != nil {
		t.Fatal(err)
	}
	publishScenarioModel(t, media.Models, editModel.ID)
	var editDefinition models.PublicModel
	definitions, err := media.Models.Public(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range definitions {
		if m.ID == editModel.ID {
			editDefinition = m
		}
	}
	parameters := map[string]any{}
	for _, f := range editDefinition.Fields {
		parameters[f.Key] = f.Default
	}
	target := canvas.Node{ID: "aba00000-0000-4000-8000-000000000009", Type: "video", SchemaVersion: 1, Name: "Edit", Size: node.Size, Data: canvas.Data{Prompt: "edit video", Generation: &canvas.Generation{ModelID: editModel.ID, TemplateRevision: editDefinition.Revision, Parameters: parameters, Drafts: map[string]map[string]any{}}}}
	edge := canvas.Edge{ID: "aba00000-0000-4000-8000-000000000010", Source: node.ID, Target: target.ID, SourcePort: "video", TargetPort: "reference-video", Order: 0}
	b = canvas.Batch{Access: b.Access, BaseRevision: 2, RequestID: "aba00000-0000-4000-8000-000000000011", Nodes: canvas.NodeBatch{Create: []canvas.Node{target}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{edge}}}
	request("POST", base+"/batch", b, user, 200)
	editInput := generation.Input{CanvasID: id, CanvasRevision: 3, SessionID: b.SessionID, LeaseGeneration: b.Generation, RequestID: "aba00000-0000-4000-8000-000000000012", NodeID: target.ID, ModelID: editModel.ID, TemplateRevision: editDefinition.Revision, Prompt: target.Data.Prompt, Parameters: parameters, InputAssetIDs: []string{}, InputVideoAssetIDs: []string{completed.Result.ID}}
	oldBase := media.InputBaseURL
	defer func() { media.InputBaseURL = oldBase }()
	// Loopback now permits the reviewed relay upload. An absent origin still
	// exercises the unavailable delivery path before using a public origin.
	media.InputBaseURL = ""
	request("POST", "/api/v1/video-tasks", editInput, user, 503)
	media.InputBaseURL = "https://canvas.example.com"
	var editTask generation.Task
	json.Unmarshal(request("POST", "/api/v1/video-tasks", editInput, user, 201), &editTask)
	var inputURL string
	originalHTTP := media.Upstream.HTTP
	media.Upstream.HTTP = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.Path == "/v1/videos/generations" {
			var body struct {
				Videos []string `json:"video_urls"`
			}
			if err := json.NewDecoder(req.Body).Decode(&body); err != nil || len(body.Videos) != 1 {
				t.Fatal("missing source video", err)
			}
			inputURL = body.Videos[0]
		}
		return originalHTTP.Transport.RoundTrip(req)
	})}
	defer func() { media.Upstream.HTTP = originalHTTP }()
	_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: editTask.ID}})
	if inputURL == "" || strings.Contains(inputURL, "mock-media-secret") {
		t.Fatal("missing or unsafe source URL")
	}
	parsed, err := url.Parse(inputURL)
	if err != nil {
		t.Fatal(err)
	}
	content := request("GET", parsed.RequestURI(), nil, "", 200)
	if len(content) == 0 {
		t.Fatal("empty video source")
	}
	request("GET", parsed.Path+"?token=invalid", nil, "", 404)
	// Tokens cannot be replayed for another asset or task.
	request("GET", strings.Replace(parsed.RequestURI(), completed.Result.ID, finished.Result.ID, 1), nil, "", 404)
	for i := 0; i < 3; i++ {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: editTask.ID}})
	}
	// Clean references before the parent fixture deletes its tasks/assets.
	db.ORM.Exec("UPDATE image_tasks SET canvas_id = NULL WHERE canvas_id = ?", id)
	db.ORM.Exec("DELETE FROM canvases WHERE id = ?", id)
}

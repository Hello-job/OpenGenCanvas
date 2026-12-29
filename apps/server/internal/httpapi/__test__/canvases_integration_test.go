package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/riverqueue/river"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
)

func exerciseCanvasPersistence(t *testing.T, ctx context.Context, db *database.DB, r *gin.Engine, images *generation.Service, user, other string, model models.Published, finished generation.Task) {
	t.Helper()
	service := canvas.New(db.ORM)
	old := images.Canvases
	images.Canvases = service
	defer func() { images.Canvases = old }()
	request := func(method, path string, input any, token string, csrf bool, want int) []byte {
		t.Helper()
		raw, _ := json.Marshal(input)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		if csrf {
			req.Header.Set("Origin", "http://127.0.0.1:3132")
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		response := httptest.NewRecorder()
		r.ServeHTTP(response, req)
		if response.Code != want {
			t.Fatalf("%s %s: got %d want %d %s", method, path, response.Code, want, response.Body.String())
		}
		return response.Body.Bytes()
	}
	id := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	base := "/api/v1/canvases/" + id
	request("PUT", base, map[string]string{"name": "Saved canvas"}, user, false, 403)
	request("PUT", base, map[string]string{"name": "Saved canvas"}, user, true, 201)
	request("PUT", base, map[string]string{"name": "Other canvas"}, other, true, 404)
	request("GET", base, nil, other, false, 404)
	request("GET", "/api/v1/canvases", nil, user, false, 200)
	session := "aaaaaaaa-0000-4000-8000-000000000001"
	var lease canvas.Lease
	json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: session}, user, true, 200), &lease)
	if !lease.Editable || lease.Generation != 1 {
		t.Fatal("lease not acquired")
	}
	a := canvas.Node{ID: "aaaaaaaa-0000-4000-8000-000000000002", Type: "text", SchemaVersion: 1, Name: "Text", Size: canvas.Size{Width: 350, Height: 180}, Data: canvas.Data{Text: "sky"}}
	b := canvas.Node{ID: "aaaaaaaa-0000-4000-8000-000000000003", Type: "image", SchemaVersion: 1, Name: "Image", Position: canvas.Point{X: 500, Y: 100}, Size: canvas.Size{Width: 480, Height: 270}, TaskID: finished.ID, Data: canvas.Data{Prompt: "mountain", AssetID: finished.Result.ID, Generation: &canvas.Generation{ModelID: model.ID, TemplateRevision: "apimart-2026-10-22", Parameters: map[string]any{"ratio": "16:9", "resolution": "2K"}, Drafts: map[string]map[string]any{}}}}
	b.Data.CinemaLook = &canvas.CinemaLook{Style: "复古对称美学"}
	edge := canvas.Edge{ID: "aaaaaaaa-0000-4000-8000-000000000004", Source: a.ID, Target: b.ID, SourcePort: "text", TargetPort: "prompt", Order: 0}
	batch := canvas.Batch{Access: canvas.Access{SessionID: session, Generation: lease.Generation}, RequestID: "aaaaaaaa-0000-4000-8000-000000000005", Nodes: canvas.NodeBatch{Create: []canvas.Node{a, b}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{edge}}}
	var saved canvas.BatchResult
	json.Unmarshal(request("POST", base+"/batch", batch, user, true, 200), &saved)
	if saved.Canvas.Revision != 1 || len(saved.Nodes.Created) != 2 || len(saved.Edges.Created) != 1 {
		t.Fatal("batch not committed")
	}
	request("POST", base+"/batch", batch, user, true, 200)
	var count int64
	db.ORM.Table("canvas_save_requests").Where("canvas_id = ?", id).Count(&count)
	if count != 1 {
		t.Fatal("save replay duplicated")
	}
	doc := canvas.Document{}
	json.Unmarshal(request("GET", base, nil, user, false, 200), &doc)
	var found canvas.Node
	for _, node := range doc.Nodes {
		if node.ID == b.ID {
			found = node
		}
	}
	if found.Result == nil || found.Result.ID != finished.Result.ID || found.TaskID != finished.ID || doc.Canvas.Name != "Saved canvas" {
		t.Fatal("result not hydrated")
	}
	var stored string
	db.ORM.Table("canvas_nodes").Select("data").Where("canvas_id = ? AND id = ?", id, b.ID).Scan(&stored)
	if strings.Contains(stored, "/api/") || strings.Contains(stored, "result") || !strings.Contains(stored, finished.Result.ID) {
		t.Fatal("temporary media representation stored")
	}
	db.ORM.Table("canvas_node_assets").Where("canvas_id = ?", id).Count(&count)
	if count != 1 {
		t.Fatal("asset reference index missing")
	}
	request("GET", base+"/save-requests/"+batch.RequestID, nil, user, false, 200)
	request("GET", base+"/save-requests/"+batch.RequestID, nil, other, false, 404)
	changed := batch
	changed.Name = imagePtr("Changed replay")
	request("POST", base+"/batch", changed, user, true, 409)
	nextSession := "aaaaaaaa-0000-4000-8000-000000000006"
	var second canvas.Lease
	json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: nextSession}, user, true, 200), &second)
	if !second.Editable || second.Collaboration || second.Revision != 1 {
		t.Fatal("new personal tab did not get an independent session")
	}
	json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{
		SessionID:  session,
		Generation: lease.Generation,
	}, user, true, 200), &lease)
	if !lease.Editable || lease.Generation != batch.Generation {
		t.Fatal("opening a second tab interrupted the first")
	}
	json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{
		SessionID:  nextSession,
		Generation: second.Generation,
		Takeover:   true,
	}, user, true, 200), &lease)
	if !lease.Editable || lease.Generation != second.Generation {
		t.Fatal("legacy takeover invalidated its own session")
	}
	// An acknowledged replay remains readable, but cannot mutate after takeover.
	request("POST", base+"/batch", batch, user, true, 200)
	stale := canvas.Batch{Access: batch.Access, BaseRevision: 1, RequestID: "aaaaaaaa-0000-4000-8000-000000000007"}
	request("POST", base+"/batch", stale, user, true, 423)
	access := canvas.Access{SessionID: nextSession, Generation: lease.Generation}
	invalid := canvas.Batch{Access: access, BaseRevision: 1, RequestID: "aaaaaaaa-0000-4000-8000-000000000008", Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: b.ID, Changes: canvas.NodeChanges{Data: &canvas.Data{Prompt: "x", AssetID: "99999999-9999-4999-8999-999999999999"}}}}}}
	request("POST", base+"/batch", invalid, user, true, 400)
	invalid.BaseRevision = 0
	request("POST", base+"/batch", invalid, user, true, 409)
	invalid.BaseRevision = 1
	invalid.Nodes.Update = nil
	invalid.Edges.Create = []canvas.Edge{{ID: "aaaaaaaa-0000-4000-8000-000000000009", Source: b.ID, Target: a.ID, SourcePort: "image", TargetPort: "reference-image"}}
	request("POST", base+"/batch", invalid, user, true, 400)
	// Rejecting an edge after node insertion must roll back node rows, revision and acknowledgement.
	if e := db.ORM.Exec(`CREATE FUNCTION reject_canvas_edge() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture rejects edge'; END $$; CREATE TRIGGER reject_canvas_edge BEFORE INSERT ON canvas_edges FOR EACH ROW EXECUTE FUNCTION reject_canvas_edge()`).Error; e != nil {
		t.Fatal(e)
	}
	extra := b
	extra.ID = "aaaaaaaa-0000-4000-8000-000000000010"
	extra.Data.AssetID = ""
	extra.TaskID = ""
	invalid.Nodes.Create = []canvas.Node{extra}
	invalid.Edges.Create = []canvas.Edge{{ID: "aaaaaaaa-0000-4000-8000-000000000011", Source: a.ID, Target: extra.ID, SourcePort: "text", TargetPort: "prompt", Order: 0}}
	request("POST", base+"/batch", invalid, user, true, 500)
	db.ORM.Exec("DROP TRIGGER reject_canvas_edge ON canvas_edges; DROP FUNCTION reject_canvas_edge()")
	db.ORM.Table("canvas_nodes").Where("canvas_id = ? AND id = ?", id, extra.ID).Count(&count)
	if count != 0 {
		t.Fatal("partial node committed")
	}
	// A canvas-bound generation uses the saved graph and persists association before the worker starts.
	prompt := "sky\n\nmountain\n\n画面风格：复古对称美学。" +
		"以居中的正面机位和对称构图组织画面。布置层次清晰的舞台式场景，用柔和均匀的布光保留道具、服装和手工布景的细节。" +
		"采用克制的复古粉彩，搭配暖米色、柔粉和浅青。"
	input := generation.Input{
		CanvasID: id, CanvasRevision: 1, SessionID: nextSession, LeaseGeneration: lease.Generation,
		RequestID: "aaaaaaaa-0000-4000-8000-000000000012", NodeID: b.ID,
		ModelID: model.ID, TemplateRevision: "apimart-2026-10-22", Prompt: prompt,
		Parameters: map[string]any{"ratio": "16:9", "resolution": "2K"}, InputAssetIDs: []string{},
	}
	badInput := input
	badInput.Prompt = "client tamper"
	request("POST", "/api/v1/image-tasks", badInput, user, true, 409)
	badInput = input
	badInput.SessionID = session
	badInput.LeaseGeneration = 1
	request("POST", "/api/v1/image-tasks", badInput, user, true, 423)
	var run generation.Task
	json.Unmarshal(request("POST", "/api/v1/image-tasks", input, user, true, 201), &run)
	if run.Prompt != prompt {
		t.Fatalf("image task prompt: %q", run.Prompt)
	}
	doc, _ = service.Get(ctx, "images-test-user", id)
	for _, node := range doc.Nodes {
		if node.ID == b.ID && node.TaskID != run.ID {
			t.Fatal("run not linked durably")
		}
	}
	b.Data.Prompt = "edited after submit"
	edit := canvas.Batch{Access: access, RequestID: "aaaaaaaa-0000-4000-8000-000000000013", BaseRevision: 1, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: b.ID, Changes: canvas.NodeChanges{Data: &b.Data}}}}}
	json.Unmarshal(request("POST", base+"/batch", edit, user, true, 200), &saved)
	w := &generation.Worker{Service: images}
	for n := 0; n < 4; n++ {
		_ = w.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: run.ID}})
		run, _ = images.Get(ctx, "images-test-user", run.ID)
		if run.Status == "succeeded" {
			break
		}
	}
	if run.Status != "succeeded" || run.CanvasID == nil || *run.CanvasID != id {
		t.Fatal("scoped generation failed", run.Status, run.ErrorCode)
	}
	doc, _ = service.Get(ctx, "images-test-user", id)
	for _, node := range doc.Nodes {
		if node.ID == b.ID && (node.Data.Prompt != "edited after submit" || node.TaskID != run.ID) {
			t.Fatal("completion overwrote node input or lost task")
		}
	}
	// Selecting the completed result and deleting its source node keeps the output in history.
	b.Data.AssetID = run.Result.ID
	edit.RequestID = "aaaaaaaa-0000-4000-8000-000000000014"
	edit.BaseRevision = saved.Canvas.Revision
	edit.Nodes.Update[0].Changes.Data = &b.Data
	json.Unmarshal(request("POST", base+"/batch", edit, user, true, 200), &saved)
	del := canvas.Batch{Access: access, RequestID: "aaaaaaaa-0000-4000-8000-000000000015", BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Delete: []string{b.ID}}}
	json.Unmarshal(request("POST", base+"/batch", del, user, true, 200), &saved)
	if len(saved.Edges.Deleted) != 1 {
		t.Fatal("incident edge not removed")
	}
	db.ORM.Table("image_assets").Where("id = ?", run.Result.ID).Count(&count)
	if count != 1 {
		t.Fatal("node deletion removed generation result")
	}
	// Zoom controls share the same save/replay, ownership and lease boundaries as node edits.
	for index, zoom := range []float64{.1, .23, 8} {
		view := canvas.Viewport{X: 12, Y: 34, Zoom: zoom}
		zoomBatch := canvas.Batch{Access: access, RequestID: fmt.Sprintf("aaaaaaaa-0000-4000-8000-%012d", 20+index), BaseRevision: saved.Canvas.Revision, Viewport: &view}
		request("POST", base+"/batch", zoomBatch, other, true, 404)
		staleZoom := zoomBatch
		staleZoom.Access = batch.Access
		request("POST", base+"/batch", staleZoom, user, true, 423)
		json.Unmarshal(request("POST", base+"/batch", zoomBatch, user, true, 200), &saved)
		request("POST", base+"/batch", zoomBatch, user, true, 200)
		json.Unmarshal(request("GET", base, nil, user, false, 200), &doc)
		if doc.Viewport != view || saved.Viewport != view {
			t.Fatal("zoom did not survive save and reload", zoom, doc.Viewport)
		}
		conflict := zoomBatch
		conflict.RequestID = fmt.Sprintf("aaaaaaaa-0000-4000-8000-%012d", 30+index)
		request("POST", base+"/batch", conflict, user, true, 409)
	}
	for index, zoom := range []float64{.09, 8.01} {
		invalidZoom := canvas.Batch{Access: access, RequestID: fmt.Sprintf("aaaaaaaa-0000-4000-8000-%012d", 40+index), BaseRevision: saved.Canvas.Revision, Viewport: &canvas.Viewport{Zoom: zoom}}
		request("POST", base+"/batch", invalidZoom, user, true, 400)
		json.Unmarshal(request("GET", base, nil, user, false, 200), &doc)
		if doc.Canvas.Revision != saved.Canvas.Revision || doc.Viewport.Zoom != 8 {
			t.Fatal("invalid zoom changed the saved canvas")
		}
	}
	request("POST", base+"/lease/release", access, user, true, 204)
	json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: session}, user, true, 200), &lease)
	if !lease.Editable || lease.Generation <= batch.Generation {
		t.Fatal("released canvas not editable")
	}
	exerciseCanvasPromptReferences(t, ctx, db, service, images, model, finished)
}

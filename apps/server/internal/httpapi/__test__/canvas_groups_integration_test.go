package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
)

// Runs inside the real PostgreSQL generation fixture, sharing its authenticated users and asset.
func exerciseCanvasGroups(t *testing.T, ctx context.Context, db *database.DB, r *gin.Engine, user, other string, assetID string) {
	t.Helper()
	request := func(method, path string, input any, token string, want int) []byte {
		t.Helper()
		raw, _ := json.Marshal(input)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		req.Header.Set("Origin", "http://127.0.0.1:3132")
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		response := httptest.NewRecorder()
		r.ServeHTTP(response, req)
		if response.Code != want {
			t.Fatalf("groups %s %s: %d want %d %s", method, path, response.Code, want, response.Body.String())
		}
		return response.Body.Bytes()
	}
	id := "bbbbbbbb-0000-4000-8000-000000000001"
	base := "/api/v1/canvases/" + id
	request("PUT", base, map[string]string{"name": "Groups fixture"}, user, 201)
	session := "bbbbbbbb-0000-4000-8000-000000000002"
	var lease canvas.Lease
	json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: session}, user, 200), &lease)
	access := canvas.Access{SessionID: session, Generation: lease.Generation}
	child := canvas.Node{ID: "bbbbbbbb-0000-4000-8000-000000000003", Type: "image", SchemaVersion: 1, Name: "Slice", Position: canvas.Point{X: 20, Y: 40}, Size: canvas.Size{Width: 480, Height: 270}, Data: canvas.Data{AssetID: assetID}}
	group := canvas.Node{ID: "bbbbbbbb-0000-4000-8000-000000000004", Type: "group", SchemaVersion: 1, Name: "Group", Size: canvas.Size{Width: 800, Height: 600}, Data: canvas.Data{Group: &canvas.GroupData{Members: []string{child.ID}, Color: "#9ca3af"}}}
	serial := 0
	revision := int64(0)
	save := func(nodes canvas.NodeBatch, want int) canvas.BatchResult {
		t.Helper()
		serial++
		b := canvas.Batch{Access: access, RequestID: fmt.Sprintf("bbbbbbbb-0000-4000-9000-%012d", serial), BaseRevision: revision, Nodes: nodes}
		var result canvas.BatchResult
		json.Unmarshal(request("POST", base+"/batch", b, user, want), &result)
		if want == 200 {
			revision = result.Canvas.Revision
			request("POST", base+"/batch", b, user, 200)
		}
		return result
	}
	save(canvas.NodeBatch{Create: []canvas.Node{child, group}}, 200)
	for _, color := range []string{
		"#a3e635",
		"#2dd4bf",
		"#6366f1",
		"#783f31",
		"#fecaca",
		"#fef3c7",
		"#bbf7d0",
		"#a5f3fc",
		"#c7d2fe",
		"#fbcfe8",
		"#ffffff",
		"#f97316",
		"#06b6d4",
		"#ec4899",
		"#9ca3af",
		"#5f2d24",
		"#ff7850",
		"#febb34",
		"#b6e833",
		"#31ef54",
		"#0df1b7",
		"#20c6eb",
		"#4685fe",
		"#8351fc",
		"#e043e3",
		"#ff44a1",
		"#ff4d63",
		"#d6d7d9",
		"#faf6d2",
		"#d1f7d6",
		"#ccebf7",
		"#d6cdf7",
		"#fad2e7",
	} {
		data := group.Data
		data.Group = &canvas.GroupData{Members: []string{child.ID}, Color: color}
		save(canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: group.ID, Changes: canvas.NodeChanges{Data: &data}}}}, 200)
		var saved canvas.Document
		json.Unmarshal(request("GET", base, nil, user, 200), &saved)
		for _, node := range saved.Nodes {
			if node.ID == group.ID && node.Data.Group.Color != color {
				t.Fatal("palette color did not persist")
			}
		}
	}

	var doc canvas.Document
	json.Unmarshal(request("GET", base, nil, user, 200), &doc)
	if len(doc.Nodes) != 2 {
		t.Fatal("group not saved")
	}
	request("GET", base, nil, other, 404)
	bad := group
	bad.ID = "bbbbbbbb-0000-4000-8000-000000000005"
	save(canvas.NodeBatch{Create: []canvas.Node{bad}}, 400) // membership collision rolls back
	var count int64
	db.ORM.WithContext(ctx).Table("canvas_nodes").Where("canvas_id = ?", id).Count(&count)
	if count != 2 {
		t.Fatal("partial group insert")
	}
	bad.Data.Group = &canvas.GroupData{Members: []string{group.ID}, Color: "#9ca3af"}
	save(canvas.NodeBatch{Create: []canvas.Node{bad}}, 400)
	bad.Data.Group = &canvas.GroupData{Members: []string{"aaaaaaaa-0000-4000-8000-000000000002"}, Color: "#9ca3af"}
	save(canvas.NodeBatch{Create: []canvas.Node{bad}}, 400) // other canvas
	board := canvas.Node{ID: "bbbbbbbb-0000-4000-8000-000000000006", Type: "storyboard", SchemaVersion: 1, Name: "Board", Size: canvas.Size{Width: 560, Height: 315}, Data: canvas.Data{Storyboard: &canvas.StoryboardData{Rows: 2, Columns: 2, AspectRatio: "16:9", CellWidth: 280, Slots: []*string{&child.ID, nil, nil, nil}}}}
	save(canvas.NodeBatch{Delete: []string{group.ID}, Create: []canvas.Node{board}}, 200)
	save(canvas.NodeBatch{Delete: []string{child.ID}}, 400) // no dangling slots
	broken := board.Data
	broken.Storyboard = &canvas.StoryboardData{Rows: 2, Columns: 2, AspectRatio: "16:9", CellWidth: 280, Slots: []*string{&child.ID, &child.ID, nil, nil}}
	save(canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: board.ID, Changes: canvas.NodeChanges{Data: &broken}}}}, 400)
	moved := board.Data
	moved.Storyboard = &canvas.StoryboardData{Rows: 2, Columns: 2, AspectRatio: "9:16", CellWidth: 280, ShowNumbers: true, Slots: []*string{nil, &child.ID, nil, nil}}
	save(canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: board.ID, Changes: canvas.NodeChanges{Data: &moved}}}}, 200)
	save(canvas.NodeBatch{Delete: []string{board.ID, child.ID}}, 200)
	save(canvas.NodeBatch{Create: []canvas.Node{child, board}}, 200) // undo reconstructs exact identities and owned asset
	json.Unmarshal(request("GET", base, nil, user, 200), &doc)
	if len(doc.Nodes) != 2 {
		t.Fatal("group undo restore")
	}
	var bound int64
	db.ORM.Table("canvas_node_assets").Where("canvas_id = ? AND node_id = ? AND asset_id = ?", id, child.ID, assetID).Count(&bound)
	if bound != 1 {
		t.Fatal("slice asset index not restored")
	}
	takeover := canvas.LeaseInput{SessionID: "bbbbbbbb-0000-4000-8000-000000000007", Takeover: true}
	request("POST", base+"/lease", takeover, user, 200)
	save(canvas.NodeBatch{Delete: []string{board.ID, child.ID}}, 423)
	request("POST", base+"/batch", canvas.Batch{Access: access, RequestID: "bbbbbbbb-0000-4000-9000-000000000099", BaseRevision: revision}, other, 404)
}

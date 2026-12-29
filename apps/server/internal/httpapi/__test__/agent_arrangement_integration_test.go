package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	"opengencanvas.local/server/internal/scope"
)

func TestAgentArrangementPersistenceIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.Open(ctx, dsn)
	must(err)
	defer db.Close()
	must(database.Migrate(ctx, db))
	accounts := auth.New(db.ORM, "http://127.0.0.1:3132", nil)
	hash, err := auth.HashPassword("Arrangement fixture 123!")
	must(err)
	tokens := map[string]string{}
	for _, id := range []string{"arrangement-owner", "arrangement-other"} {
		must(db.ORM.Create(&auth.User{
			ID: id, Email: id + "@example.test", PasswordHash: hash, Role: "user",
		}).Error)
		must(scope.EnsurePersonal(db.ORM, id))
		_, token, loginErr := accounts.Login(ctx, id+"@example.test", "Arrangement fixture 123!")
		must(loginErr)
		tokens[id] = token
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	canvasapi.Register(router, accounts, canvas.New(db.ORM))
	request := func(method, path string, body any, actor string, want int) []byte {
		t.Helper()
		raw, marshalErr := json.Marshal(body)
		must(marshalErr)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w.Body.Bytes()
	}
	uid := func(n int) string { return fmt.Sprintf("a1110000-0000-4000-8000-%012d", n) }
	base, owner := "/api/v1/canvases/"+uid(1), "arrangement-owner"
	read := func() canvas.Document {
		t.Helper()
		var doc canvas.Document
		must(json.Unmarshal(request("GET", base, nil, owner, 200), &doc))
		sort.Slice(doc.Nodes, func(i, j int) bool { return doc.Nodes[i].ID < doc.Nodes[j].ID })
		sort.Slice(doc.Edges, func(i, j int) bool { return doc.Edges[i].ID < doc.Edges[j].ID })
		return doc
	}
	request("PUT", base, map[string]string{"name": "Agent 层级布局"}, owner, 201)
	var lease canvas.Lease
	must(json.Unmarshal(request("POST", base+"/lease", canvas.LeaseInput{SessionID: uid(2)}, owner, 200), &lease))
	access := canvas.Access{SessionID: uid(2), Generation: lease.Generation}
	doc := read()
	ops := []canvas.AgentOp{}
	content := "保留正文与提示词"
	for i, kind := range []string{"text", "image", "image", "video"} {
		ops = append(ops, canvas.AgentOp{Type: "add_node", ID: uid(10 + i), NodeType: kind, Content: &content})
	}
	for i, pair := range [][2]int{{10, 11}, {10, 12}, {11, 13}, {12, 13}} {
		ops = append(ops, canvas.AgentOp{
			Type: "connect_nodes", ID: uid(20 + i), Source: uid(pair[0]), Target: uid(pair[1]),
		})
	}
	batch, err := canvas.CompileAgentOps(doc, uid(30), ops)
	must(err)
	batch.Access = access
	request("POST", base+"/batch", batch, owner, 200)
	request("POST", base+"/batch", batch, owner, 200)
	request("GET", base, nil, "arrangement-other", 404)
	request("POST", base+"/batch", batch, "arrangement-other", 404)
	doc = read()
	if doc.Canvas.Revision != 1 || len(doc.Nodes) != 4 || len(doc.Edges) != 4 {
		t.Fatal("creation replay changed graph or revision")
	}
	ids := []string{uid(13), uid(12), uid(10), uid(11)}
	ops, err = canvas.AgentArrangement(doc, ids, "")
	must(err)
	batch, err = canvas.CompileAgentArrangement(doc, uid(31), ops)
	must(err)
	batch.Access = access
	// Every failure must leave all positions and the graph revision unchanged.
	trigger := `CREATE FUNCTION reject_agent_arrangement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.id = 'a1110000-0000-4000-8000-000000000013' THEN
RAISE EXCEPTION 'fixture rejects final node'; END IF; RETURN NEW; END $$;
CREATE TRIGGER reject_agent_arrangement BEFORE UPDATE ON canvas_nodes
FOR EACH ROW EXECUTE FUNCTION reject_agent_arrangement()`
	must(db.ORM.Exec(trigger).Error)
	request("POST", base+"/batch", batch, owner, 500)
	must(db.ORM.Exec("DROP TRIGGER reject_agent_arrangement ON canvas_nodes; " +
		"DROP FUNCTION reject_agent_arrangement()").Error)
	afterFailure := read()
	if !reflect.DeepEqual(doc, afterFailure) {
		t.Fatal("failed arrangement partially persisted")
	}
	request("POST", base+"/batch", batch, owner, 200)
	request("POST", base+"/batch", batch, owner, 200)
	arranged := read()
	if arranged.Canvas.Revision != 2 || !reflect.DeepEqual(doc.Edges, arranged.Edges) {
		t.Fatal("arrangement changed edges or replay advanced revision")
	}
	positions := map[string]canvas.Point{}
	for _, node := range arranged.Nodes {
		positions[node.ID] = node.Position
		if node.Type == "text" && node.Data.Text != content || node.Type != "text" && node.Data.Prompt != content {
			t.Fatal("arrangement changed content")
		}
	}
	if positions[uid(10)].X >= positions[uid(11)].X || positions[uid(11)].X != positions[uid(12)].X ||
		positions[uid(12)].X >= positions[uid(13)].X {
		t.Fatal("saved graph lost branch/merge hierarchy", positions)
	}
	for _, update := range batch.Nodes.Update {
		if positions[update.ID] != *update.Changes.Position {
			t.Fatal("readback lost proposed position")
		}
	}
	stale := batch
	stale.RequestID = uid(32)
	request("POST", base+"/batch", stale, owner, 409)
	// Panning between read, proposal and save does not change the graph.
	canvases := canvas.New(db.ORM)
	pan := canvas.EmptyBatch(uid(40), 2)
	pan.Access, pan.Viewport = access, &canvas.Viewport{X: 400, Y: -200, Zoom: .5}
	request("POST", base+"/batch", pan, owner, 200)
	must(canvases.CheckArrangementRevision(ctx, owner, uid(1), 2))
	if err := canvases.CheckArrangementRevision(ctx, "arrangement-other", uid(1), 2); err == nil {
		t.Fatal("foreign user accepted arrangement revision")
	}
	ops, err = canvas.AgentArrangement(arranged, ids, "grid")
	must(err)
	move, err := canvas.CompileAgentArrangement(arranged, uid(41), ops)
	must(err)
	move.Access = access
	pan.RequestID, pan.BaseRevision = uid(42), 3
	pan.Viewport = &canvas.Viewport{X: 800, Y: -300, Zoom: .7}
	request("POST", base+"/batch", pan, owner, 200)
	request("POST", base+"/batch", move, owner, 200)
	request("POST", base+"/batch", move, owner, 200)
	if got := read(); got.Canvas.Revision != 5 || got.Viewport != *pan.Viewport {
		t.Fatal("arrangement replay changed revision or overwrote newer viewport")
	}
	_, err = canvases.VerifyAgentReceipt(ctx, owner, uid(1), move)
	must(err)
	// A content edit, even without a position change, is a real conflict.
	edit := canvas.EmptyBatch(uid(43), 5)
	edit.Access = access
	data := arranged.Nodes[0].Data
	data.Text = "用户的新正文"
	edit.Nodes.Update = []canvas.NodeUpdate{{ID: arranged.Nodes[0].ID, Changes: canvas.NodeChanges{Data: &data}}}
	request("POST", base+"/batch", edit, owner, 200)
	if err := canvases.CheckArrangementRevision(ctx, owner, uid(1), 5); err == nil {
		t.Fatal("content edit accepted as viewport-only")
	}
	move.RequestID, move.BaseRevision = uid(44), 5
	request("POST", base+"/batch", move, owner, 409)
	// Edge edits also retain the conflict, and failures leave current data intact.
	edit = canvas.EmptyBatch(uid(45), 6)
	edit.Access = access
	edit.Edges.Delete = []string{arranged.Edges[0].ID}
	request("POST", base+"/batch", edit, owner, 200)
	move.RequestID, move.BaseRevision = uid(46), 6
	request("POST", base+"/batch", move, owner, 409)
	if got := read(); got.Canvas.Revision != 7 || got.Nodes[0].Data.Text != data.Text {
		t.Fatal("conflicting arrangement overwrote current document")
	}
	request("POST", base+"/lease", canvas.LeaseInput{SessionID: uid(3), Takeover: true}, owner, 200)
	stale.BaseRevision = 7
	request("POST", base+"/batch", stale, owner, 423)
}

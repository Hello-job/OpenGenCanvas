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
	"strings"
	"sync"
	"testing"
	"time"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/teams"
)

func TestCanvasCollaborationIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	db, e := database.Open(ctx, dsn)
	must(e)
	defer db.Close()
	must(database.Migrate(ctx, db))
	must(database.Migrate(ctx, db))
	hash, e := auth.HashPassword("Collaboration fixture 123!")
	must(e)
	accounts := auth.New(db.ORM, "http://127.0.0.1:3046", nil)
	tokens := map[string]string{}
	for _, id := range []string{"collab-owner", "collab-editor", "collab-viewer", "collab-outside"} {
		must(db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", PasswordHash: hash, Role: "user"}).Error)
		must(scope.EnsurePersonal(db.ORM, id))
		_, token, e := accounts.Login(ctx, id+"@example.test", "Collaboration fixture 123!")
		must(e)
		tokens[id] = token
	}
	uid := func(n int) string { return fmt.Sprintf("c0460000-0000-4000-8000-%012d", n) }
	teamID := uid(1)
	ts := &teams.Service{DB: db.ORM}
	_, e = ts.Create(ctx, "collab-owner", teamID, "协作验收")
	must(e)
	must(db.ORM.Exec("INSERT INTO team_members(team_id,user_id,role) VALUES(?,?,'editor'),(?,?,'viewer')", teamID, "collab-editor", teamID, "collab-viewer").Error)
	s := canvas.New(db.ORM)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	canvasapi.Register(router, accounts, s)
	modelService, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{46}, 32)))
	must(e)
	registerModelRoutes(router, accounts, modelService)
	canvasapi.RegisterRealtime(router, accounts, s, "http://127.0.0.1:18046", "fixture-realtime-proxy-key")
	request := func(actor, path string, body any, want int) []byte {
		t.Helper()
		raw, _ := json.Marshal(body)
		r := httptest.NewRequest("POST", path, bytes.NewReader(raw))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", accounts.PublicURL)
		r.Header.Set("X-OpenGenCanvas-Request", "1")
		r.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: %d expected %d: %s", actor, path, w.Code, want, w.Body.String())
		}
		return w.Body.Bytes()
	}
	id := uid(2)
	_, e = s.Create(ctx, "collab-owner", id, "多人画布", scope.TeamID(teamID))
	must(e)
	a := canvas.Access{SessionID: uid(3)}
	lease, e := s.Claim(ctx, "collab-owner", id, canvas.LeaseInput{SessionID: a.SessionID})
	must(e)
	a.Generation = lease.Generation
	b := canvas.Access{SessionID: uid(4)}
	lease, e = s.Claim(ctx, "collab-editor", id, canvas.LeaseInput{SessionID: b.SessionID})
	must(e)
	b.Generation = lease.Generation
	if !lease.Editable || !lease.Collaboration {
		t.Fatal("team editors remain exclusive", lease)
	}
	viewer := canvas.Access{SessionID: uid(5)}
	lease, e = s.Claim(ctx, "collab-viewer", id, canvas.LeaseInput{SessionID: viewer.SessionID})
	must(e)
	viewer.Generation = lease.Generation
	if lease.Editable || !lease.Collaboration {
		t.Fatal(lease)
	}
	base := "/api/v1/canvases/" + id

	var roomMeta json.RawMessage
	proxyRequest := func(path, actor, key string, body any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest("POST", "/internal/realtime/"+path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Realtime", key)
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		return out
	}
	t.Run("upstream proxy envelopes authenticate without exposing sessions", func(t *testing.T) {
		body := map[string]any{"client": uid(90), "transport": "websocket", "protocol": "json", "encoding": "json", "name": "js", "version": "5.8.0", "data": map[string]any{"canvasId": id, "sessionId": b.SessionID, "generation": b.Generation}}
		if out := proxyRequest("connect", "collab-editor", "", body); out.Code != 403 {
			t.Fatal(out.Code)
		}
		out := proxyRequest("connect", "collab-editor", "fixture-realtime-proxy-key", body)
		var response struct {
			Result struct {
				User string          `json:"user"`
				Meta json.RawMessage `json:"meta"`
				Subs map[string]any  `json:"subs"`
			}
			Disconnect any
		}
		must(json.Unmarshal(out.Body.Bytes(), &response))
		if out.Code != 200 || response.Result.User != "collab-editor" || len(response.Result.Subs) != 1 || response.Disconnect != nil {
			t.Fatal("connect envelope", out.Code, out.Body.String())
		}
		roomMeta = response.Result.Meta
		if bytes.Contains(roomMeta, []byte(tokens["collab-editor"])) {
			t.Fatal("raw session in metadata")
		}
		refresh := proxyRequest("refresh", "collab-editor", "fixture-realtime-proxy-key", map[string]any{"user": "collab-editor", "client": uid(90), "transport": "websocket", "meta": roomMeta})
		if !strings.Contains(refresh.Body.String(), "expire_at") {
			t.Fatal("refresh envelope", refresh.Body.String())
		}
		publish := map[string]any{"user": "collab-editor", "client": uid(90), "channel": "canvas:" + id,
			"meta": roomMeta, "data": map[string]any{
				"type": "cursor", "position": map[string]any{"x": 120, "y": -80}, "sequence": 1,
			}}
		if out := proxyRequest("publish", "collab-editor", "", publish); out.Code != 403 {
			t.Fatal("cursor proxy accepted missing private key")
		}
		published := proxyRequest("publish", "collab-editor", "fixture-realtime-proxy-key", publish)
		var cursor struct {
			Result struct {
				SkipHistory bool `json:"skip_history"`
				Data        struct {
					UserID    string        `json:"userId"`
					SessionID string        `json:"sessionId"`
					Name      string        `json:"name"`
					Position  *canvas.Point `json:"position"`
				} `json:"data"`
			} `json:"result"`
		}
		must(json.Unmarshal(published.Body.Bytes(), &cursor))
		if !cursor.Result.SkipHistory || cursor.Result.Data.UserID != "collab-editor" ||
			cursor.Result.Data.SessionID != b.SessionID || cursor.Result.Data.Name != "collab-editor@example.test" ||
			cursor.Result.Data.Position == nil || cursor.Result.Data.Position.X != 120 {
			t.Fatal("cursor identity or payload", published.Body.String())
		}
		for _, payload := range []any{
			map[string]any{"type": "changed", "sequence": 2},
			map[string]any{"type": "cursor", "sequence": 2, "position": map[string]any{"x": 1e8, "y": 0}},
			map[string]any{"type": "cursor", "sequence": 2, "name": "forged", "position": nil},
		} {
			publish["data"] = payload
			if out := proxyRequest(
				"publish", "collab-editor", "fixture-realtime-proxy-key", publish,
			); !strings.Contains(out.Body.String(), "invalid cursor") {
				t.Fatal("invalid cursor accepted", out.Body.String())
			}
		}
		publish["data"] = map[string]any{"type": "cursor", "position": nil, "sequence": 3}
		publish["channel"] = "canvas:" + uid(99)
		if out := proxyRequest(
			"publish", "collab-editor", "fixture-realtime-proxy-key", publish,
		); !strings.Contains(out.Body.String(), "permission denied") {
			t.Fatal("cross room cursor accepted", out.Body.String())
		}
	})
	empty := func(access canvas.Access, rev int64, n int) canvas.Batch {
		return canvas.Batch{Access: access, RequestID: uid(n), BaseRevision: rev, Nodes: canvas.NodeBatch{Create: []canvas.Node{}, Update: []canvas.NodeUpdate{}, Delete: []string{}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{}, Update: []canvas.EdgeUpdate{}, Delete: []string{}}}
	}
	proofFor := func(actor, canvasID string, access canvas.Access) canvas.Access {
		t.Helper()
		doc, e := s.Get(ctx, actor, canvasID)
		must(e)
		state, e := s.Sync(ctx, actor, canvasID, canvas.SyncInput{Access: access, After: doc.Canvas.Revision})
		must(e)
		c := &canvas.WriteContext{Protocol: 1, Nodes: map[string]int64{}, Edges: map[string]int64{}, Locks: map[string]int64{}}
		for _, n := range doc.Nodes {
			c.Nodes[n.ID] = n.Version
		}
		for _, n := range doc.Edges {
			c.Edges[n.ID] = n.Version
		}
		for _, l := range state.Locks {
			if l.SessionID != nil && *l.SessionID == access.SessionID {
				c.Locks[l.NodeID] = l.Generation
			}
		}
		access.Collaboration = c
		return access
	}
	proof := func(actor string, access canvas.Access) canvas.Access { return proofFor(actor, id, access) }

	a = proof("collab-owner", a)
	first := empty(a, 0, 10)
	for _, n := range []int{11, 12} {
		first.Nodes.Create = append(first.Nodes.Create, canvas.Node{ID: uid(n), Type: "text", SchemaVersion: 1, Name: "文本", Position: canvas.Point{X: float64(n-11) * 460, Y: 0}, Size: canvas.Size{Width: 420, Height: 260}, Data: canvas.Data{Text: "初始内容", Prompt: ""}})
	}
	_, e = s.Save(ctx, "collab-owner", id, first)
	must(e)
	a = proof("collab-owner", a)
	must(s.LockNodes(ctx, "collab-owner", id, canvas.LockInput{Access: a, NodeIDs: []string{uid(12)}, Release: true}))
	must(s.LockNodes(ctx, "collab-editor", id, canvas.LockInput{Access: b, NodeIDs: []string{uid(12)}}))
	a = proof("collab-owner", a)
	b = proof("collab-editor", b)
	t.Run("disjoint concurrent writes keep both edits", func(t *testing.T) {
		left, right := empty(a, 1, 20), empty(b, 1, 21)
		da, dbb := canvas.Data{Text: "负责人修改"}, canvas.Data{Text: "成员修改"}
		left.Nodes.Update = []canvas.NodeUpdate{{ID: uid(11), Changes: canvas.NodeChanges{Data: &da}}}
		right.Nodes.Update = []canvas.NodeUpdate{{ID: uid(12), Changes: canvas.NodeChanges{Data: &dbb}}}
		var wg sync.WaitGroup
		errs := make(chan error, 2)
		for i, in := range []canvas.Batch{left, right} {
			wg.Add(1)
			go func(i int, in canvas.Batch) {
				defer wg.Done()
				actor := "collab-owner"
				if i == 1 {
					actor = "collab-editor"
				}
				_, e := s.Save(ctx, actor, id, in)
				errs <- e
			}(i, in)
		}
		wg.Wait()
		close(errs)
		for err := range errs {
			must(err)
		}
		doc, e := s.Get(ctx, "collab-owner", id)
		must(e)
		if doc.Canvas.Revision != 3 {
			t.Fatal(doc.Canvas.Revision)
		}
		values := map[string]string{}
		for _, n := range doc.Nodes {
			values[n.ID] = n.Data.Text
		}
		if values[uid(11)] != da.Text || values[uid(12)] != dbb.Text {
			t.Fatal(values)
		}
		// Lost response: exact request recovers even after later commits.
		_, e = s.Save(ctx, "collab-owner", id, left)
		must(e)
		left.BaseRevision++
		if _, e = s.Save(ctx, "collab-owner", id, left); e != canvas.ErrConflict {
			t.Fatal("changed replay accepted", e)
		}
	})
	a = proof("collab-owner", a)
	b = proof("collab-editor", b)
	t.Run("node fence, version and role are server enforced", func(t *testing.T) {
		steal := empty(a, 3, 22)
		name := "越权"
		steal.Nodes.Update = []canvas.NodeUpdate{{ID: uid(12), Changes: canvas.NodeChanges{Name: &name}}}
		request("collab-owner", base+"/batch", steal, 423)
		mustErr := s.LockNodes(ctx, "collab-owner", id, canvas.LockInput{Access: a, NodeIDs: []string{uid(11), uid(12)}})
		if mustErr != canvas.ErrNodeLocked {
			t.Fatal(mustErr)
		}
		request("collab-viewer", base+"/collaboration/locks", canvas.LockInput{Access: viewer, NodeIDs: []string{uid(11)}}, 403)
		stale := empty(a, 1, 23)
		stale.Collaboration.Nodes[uid(11)]--
		stale.Nodes.Update = []canvas.NodeUpdate{{ID: uid(11), Changes: canvas.NodeChanges{Name: &name}}}
		request("collab-owner", base+"/batch", stale, 409)
		old := empty(canvas.Access{SessionID: a.SessionID, Generation: a.Generation}, 3, 24)
		old.Nodes.Update = stale.Nodes.Update
		request("collab-owner", base+"/batch", old, 423)
	})
	a = proof("collab-owner", a)
	t.Run("expired lock and late release cannot affect new owner", func(t *testing.T) {
		old := a
		must(db.ORM.Exec("UPDATE canvas_node_locks SET expires_at=clock_timestamp()-interval '1 second' WHERE canvas_id=? AND node_id=?", id, uid(11)).Error)
		must(s.LockNodes(ctx, "collab-editor", id, canvas.LockInput{Access: b, NodeIDs: []string{uid(11)}}))
		must(s.LockNodes(ctx, "collab-owner", id, canvas.LockInput{Access: old, NodeIDs: []string{uid(11)}, Release: true}))
		late := empty(old, 3, 25)
		name := "旧页面"
		late.Nodes.Update = []canvas.NodeUpdate{{ID: uid(11), Changes: canvas.NodeChanges{Name: &name}}}
		request("collab-owner", base+"/batch", late, 423)
		b = proof("collab-editor", b)
		if b.Collaboration.Locks[uid(11)] <= old.Collaboration.Locks[uid(11)] {
			t.Fatal("lock generation did not advance")
		}
		must(s.LockNodes(ctx, "collab-editor", id, canvas.LockInput{Access: b, NodeIDs: []string{uid(11)}, Release: true}))
		must(s.LockNodes(ctx, "collab-owner", id, canvas.LockInput{Access: a, NodeIDs: []string{uid(11)}}))
		a = proof("collab-owner", a)
	})
	t.Run("events, versions, document and receipt rollback together", func(t *testing.T) {
		doc, e := s.Get(ctx, "collab-owner", id)
		must(e)
		in := empty(a, doc.Canvas.Revision, 26)
		name := "事务保存"
		in.Nodes.Update = []canvas.NodeUpdate{{ID: uid(11), Changes: canvas.NodeChanges{Name: &name}}}
		counts := map[string]int64{}
		for _, table := range []string{"canvas_save_requests", "canvas_change_events", "centrifugo_outbox"} {
			var n int64
			must(db.ORM.Table(table).Count(&n).Error)
			counts[table] = n
		}
		must(db.ORM.Exec("CREATE FUNCTION fail_collaboration_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture rollback'; END $$; CREATE TRIGGER fail_collaboration_event BEFORE INSERT ON canvas_change_events FOR EACH ROW EXECUTE FUNCTION fail_collaboration_event()").Error)
		request("collab-owner", base+"/batch", in, 500)
		must(db.ORM.Exec("DROP TRIGGER fail_collaboration_event ON canvas_change_events").Error)
		current, e := s.Get(ctx, "collab-owner", id)
		must(e)
		if current.Canvas.Revision != doc.Canvas.Revision {
			t.Fatal("partial revision")
		}
		for table, n := range counts {
			var after int64
			must(db.ORM.Table(table).Count(&after).Error)
			if after != n {
				t.Fatal("partial write", table)
			}
		}
		request("collab-owner", base+"/batch", in, 200)
		var state canvas.CollaborationSync
		must(json.Unmarshal(request("collab-viewer", base+"/collaboration/sync", canvas.SyncInput{Access: viewer, After: 0}, 200), &state))
		if state.CanEdit || len(state.Events) != 4 || len(state.Peers) != 3 {
			t.Fatal("viewer catchup", state.CanEdit, len(state.Events), len(state.Peers))
		}
	})
	t.Run("removal revokes old writes, room and locks", func(t *testing.T) {
		must(db.ORM.Exec("UPDATE team_members SET active=false,version=version+1 WHERE team_id=? AND user_id='collab-editor'", teamID).Error)
		request("collab-editor", base+"/collaboration/sync", canvas.SyncInput{Access: b, After: 4}, 404)
		request("collab-editor", base+"/collaboration/locks", canvas.LockInput{Access: b, NodeIDs: []string{uid(12)}}, 404)
		refreshed := proxyRequest("refresh", "collab-editor", "fixture-realtime-proxy-key", map[string]any{"user": "collab-editor", "client": uid(90), "meta": roomMeta})
		if !strings.Contains(refreshed.Body.String(), "canvas_access_changed") {
			t.Fatal("revoked refresh accepted")
		}
		published := proxyRequest("publish", "collab-editor", "fixture-realtime-proxy-key", map[string]any{
			"user": "collab-editor", "channel": "canvas:" + id, "meta": roomMeta,
			"data": map[string]any{"type": "cursor", "position": nil, "sequence": 4},
		})
		if !strings.Contains(published.Body.String(), "canvas_access_changed") {
			t.Fatal("revoked cursor accepted", published.Body.String())
		}
		if e := s.AuthorizeRoom(ctx, "collab-editor", id, b); e == nil {
			t.Fatal("revoked socket authorization")
		}
		must(s.LockNodes(ctx, "collab-owner", id, canvas.LockInput{Access: a, NodeIDs: []string{uid(12)}}))
		var n int64
		must(db.ORM.Table("centrifugo_outbox").Where("method='disconnect' AND payload->>'user'='collab-editor'").Count(&n).Error)
		if n < 1 {
			t.Fatal("no committed revocation")
		}
	})
	t.Run("personal tabs can save independently and stale edits stay fenced", func(t *testing.T) {
		personal := uid(30)
		_, e = s.Create(ctx, "collab-owner", personal, "个人")
		must(e)
		one, e := s.Claim(ctx, "collab-owner", personal, canvas.LeaseInput{SessionID: uid(31)})
		must(e)
		two, e := s.Claim(ctx, "collab-owner", personal, canvas.LeaseInput{SessionID: uid(32)})
		must(e)
		if !one.Editable || !two.Editable || one.Collaboration || two.Collaboration {
			t.Fatal(one, two)
		}
		first := canvas.Access{SessionID: uid(31), Generation: one.Generation}
		second := canvas.Access{SessionID: uid(32), Generation: two.Generation}
		save := func(access canvas.Access, request int, revision int64, name string) error {
			_, err := s.Save(ctx, "collab-owner", personal, canvas.Batch{
				Access: access, RequestID: uid(request), BaseRevision: revision, Name: &name,
			})
			return err
		}
		must(save(first, 301, 0, "first"))
		if err := save(second, 302, 0, "stale"); err != canvas.ErrConflict {
			t.Fatal("stale write was not rejected", err)
		}
		renewed, err := s.Claim(ctx, "collab-owner", personal, canvas.LeaseInput{
			SessionID:  second.SessionID,
			Generation: second.Generation,
		})
		must(err)
		if !renewed.Editable || renewed.Generation != second.Generation || renewed.Revision != 1 {
			t.Fatal("second tab did not observe first save", renewed)
		}
		must(save(second, 303, 1, "second"))
		must(s.Release(ctx, "collab-owner", personal, first))
		if err = save(first, 304, 2, "released"); err != canvas.ErrReadOnly {
			t.Fatal("released session could save", err)
		}
		must(save(second, 305, 2, "still editing"))
		reopened, err := s.Claim(ctx, "collab-owner", personal, canvas.LeaseInput{SessionID: first.SessionID})
		must(err)
		if reopened.Generation <= first.Generation {
			t.Fatal("expired generation reused")
		}
		must(s.Release(ctx, "collab-owner", personal, first))
		first.Generation = reopened.Generation
		must(save(first, 306, 3, "reopened"))
	})
	t.Run("rich text and size are saved atomically", func(t *testing.T) {
		cid, nodeID, sessionID := uid(80), uid(81), uid(82)
		_, err := s.Create(ctx, "collab-owner", cid, "文本验收")
		must(err)
		lease, err := s.Claim(ctx, "collab-owner", cid, canvas.LeaseInput{SessionID: sessionID})
		must(err)
		access := canvas.Access{SessionID: sessionID, Generation: lease.Generation}
		path := "/api/v1/canvases/" + cid + "/batch"
		create := empty(access, 0, 83)
		create.Nodes.Create = []canvas.Node{{
			ID: nodeID, Type: "text", SchemaVersion: 1, Name: "旧文本",
			Size: canvas.Size{Width: 350, Height: 180}, Data: canvas.Data{Text: "旧文本"},
		}}
		request("collab-owner", path, create, 200)

		var content canvas.TextBlock
		must(json.Unmarshal([]byte(`{
			"type":"doc",
			"content":[
				{"type":"heading","attrs":{"level":2},"content":[
					{"type":"text","text":"标题","marks":[{"type":"bold"}]}
				]},
				{"type":"paragraph","content":[
					{"type":"text","text":"正文"},{"type":"hardBreak"},{"type":"text","text":"第二行"}
				]},
				{"type":"horizontalRule"}
			]
		}`), &content))
		data := canvas.Data{Text: "标题\n正文\n第二行\n", RichText: &content, TextColor: "#fef3c7"}
		size := canvas.Size{Width: 478, Height: 264}
		save := empty(access, 1, 84)
		save.Nodes.Update = []canvas.NodeUpdate{{ID: nodeID, Changes: canvas.NodeChanges{Size: &size, Data: &data}}}
		request("collab-outside", path, save, 404)
		data.Text = "与文档不一致"
		request("collab-owner", path, save, 400)
		before, err := s.Get(ctx, "collab-owner", cid)
		must(err)
		if before.Canvas.Revision != 1 || before.Nodes[0].Data.RichText != nil || before.Nodes[0].Size.Width != 350 {
			t.Fatal("invalid text update changed the saved canvas")
		}

		data.Text = "标题\n正文\n第二行\n"
		saved := request("collab-owner", path, save, 200)
		replay := request("collab-owner", path, save, 200)
		if !bytes.Equal(saved, replay) {
			t.Fatal("idempotent replay changed the response")
		}
		after, err := s.Get(ctx, "collab-owner", cid)
		must(err)
		node := after.Nodes[0]
		if after.Canvas.Revision != 2 || node.Size != size || node.Data.Text != data.Text ||
			node.Data.TextColor != data.TextColor || node.Data.RichText == nil ||
			node.Data.RichText.Content[0].Content[0].Marks[0].Type != "bold" {
			t.Fatalf("text node did not round-trip: %+v", node)
		}
	})
	t.Run("explicit undo reacquires a fence and event gaps reload a snapshot", func(t *testing.T) {
		cid := uid(60)
		_, e := s.Create(ctx, "collab-owner", cid, "撤销", scope.TeamID(teamID))
		must(e)
		lease, e := s.Claim(ctx, "collab-owner", cid, canvas.LeaseInput{SessionID: uid(61)})
		must(e)
		access := proofFor("collab-owner", cid, canvas.Access{SessionID: uid(61), Generation: lease.Generation})
		text := canvas.Node{ID: uid(62), Type: "text", SchemaVersion: 1, Name: "文本", Position: canvas.Point{}, Size: canvas.Size{Width: 420, Height: 260}, Data: canvas.Data{Text: "保留内容"}}
		image := canvas.Node{ID: uid(63), Type: "image", SchemaVersion: 1, Name: "图片", Position: canvas.Point{X: 500}, Size: canvas.Size{Width: 360, Height: 240}, Data: canvas.Data{}}
		batch := empty(access, 0, 64)
		batch.Nodes.Create = []canvas.Node{text, image}
		_, e = s.Save(ctx, "collab-owner", cid, batch)
		must(e)
		access = proofFor("collab-owner", cid, access)
		edge := canvas.Edge{ID: uid(65), Source: text.ID, Target: image.ID, SourcePort: "text", TargetPort: "prompt", Order: 0}
		batch = empty(access, 1, 66)
		batch.Edges.Create = []canvas.Edge{edge}
		_, e = s.Save(ctx, "collab-owner", cid, batch)
		must(e)
		access = proofFor("collab-owner", cid, access)
		old := access
		batch = empty(access, 2, 67)
		batch.Nodes.Delete = []string{text.ID}
		_, e = s.Save(ctx, "collab-owner", cid, batch)
		must(e)
		batch = empty(old, 3, 68)
		batch.Nodes.Create = []canvas.Node{text}
		if _, e = s.Save(ctx, "collab-owner", cid, batch); e != canvas.ErrNodeLocked {
			t.Fatal("restore accepted stale fence", e)
		}
		must(s.LockNodes(ctx, "collab-owner", cid, canvas.LockInput{Access: access, NodeIDs: []string{text.ID}, Restore: true}))
		access = proofFor("collab-owner", cid, access)
		batch = empty(access, 3, 69)
		batch.Nodes.Create = []canvas.Node{text}
		batch.Edges.Create = []canvas.Edge{edge}
		restored, e := s.Save(ctx, "collab-owner", cid, batch)
		must(e)
		if restored.Nodes.Created[0].Version != 4 || restored.Edges.Created[0].Version != 3 || access.Collaboration.Locks[text.ID] <= old.Collaboration.Locks[text.ID] {
			t.Fatal("restore lost monotonic versions", restored)
		}
		must(db.ORM.Where("canvas_id=? AND revision=2", cid).Table("canvas_change_events").Delete(nil).Error)
		state, e := s.Sync(ctx, "collab-owner", cid, canvas.SyncInput{Access: access, After: 0})
		must(e)
		if state.Snapshot == nil || len(state.Events) != 0 || len(state.Snapshot.Nodes) != 2 || len(state.Snapshot.Edges) != 1 {
			t.Fatal("event gap returned an incomplete patch")
		}
	})
	for _, table := range []string{"image_tasks", "agent_runs", "credit_entries", "credit_execution_charges"} {
		var count int64
		must(db.ORM.Table(table).Count(&count).Error)
		if count != 0 {
			t.Fatal("collaboration created generation or billing", table)
		}
	}

	if marker := os.Getenv("COLLAB_UI_DONE"); marker != "" {
		// Restore the fixture member and keep official handlers available for browser QA.
		must(db.ORM.Exec("UPDATE team_members SET active=true,version=version+1 WHERE team_id=? AND user_id='collab-editor'", teamID).Error)
		must(s.Release(ctx, "collab-owner", id, a))
		must(s.Release(ctx, "collab-editor", id, b))
		listener, e := net.Listen("tcp", "127.0.0.1:18246")
		must(e)
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("Collaboration UI ready on 18246, canvas", id)
		for until := time.Now().Add(25 * time.Minute); time.Now().Before(until); {
			if _, e := os.Stat(marker); e == nil {
				return
			}
			time.Sleep(time.Second)
		}
		t.Fatal("UI timed out")
	}
}

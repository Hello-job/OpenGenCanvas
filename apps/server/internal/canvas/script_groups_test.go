package canvas

import (
	"context"
	"crypto/rand"
	"fmt"
	"net/url"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"
)

func scriptGroupFixture() (Node, map[string]Node) {
	sourceID := "cf000000-0000-4000-8000-000000000001"
	childID := "cf000000-0000-4000-8000-000000000002"
	groupID := "cf000000-0000-4000-8000-000000000003"
	itemID := "cf000000-0000-4000-8000-000000000004"
	sequence := int64(1)
	group := Node{ID: groupID, Type: "group", Data: Data{Group: &GroupData{Members: []string{childID}, Color: "#9ca3af", ScriptSource: &ScriptGroupSource{NodeID: sourceID, Revision: 1, Kind: "image", ItemIDs: []string{itemID}, Sequence: &sequence}}}}
	return group, map[string]Node{sourceID: {ID: sourceID, Type: "script"}, childID: {ID: childID, Type: "image"}, groupID: group}
}
func TestScriptGroupSourceHistoryAndBoundaries(t *testing.T) {
	group, nodes := scriptGroupFixture()
	if !groupDataOK(group) || !groupMembersOK(nodes) {
		t.Fatal("valid script group rejected")
	}
	sourceID := group.Data.Group.ScriptSource.NodeID
	delete(nodes, sourceID)
	if !groupMembersOK(nodes) {
		t.Fatal("deleting source invalidated historical group")
	}
	nodes[sourceID] = Node{ID: sourceID, Type: "text"}
	if groupMembersOK(nodes) {
		t.Fatal("same-canvas wrong-type source accepted")
	}
	for _, mutate := range []func(*GroupData){
		func(g *GroupData) { g.ScriptSource.Revision = 0 },
		func(g *GroupData) { g.ScriptSource.Kind = "audio" },
		func(g *GroupData) { g.ScriptSource.ItemIDs = []string{} },
		func(g *GroupData) { g.ScriptSource.NodeID = "invalid" },
		func(g *GroupData) { v := int64(0); g.ScriptSource.Sequence = &v },
		func(g *GroupData) {
			g.Members = append(g.Members, g.Members[0])
			g.ScriptSource.ItemIDs = append(g.ScriptSource.ItemIDs, g.ScriptSource.ItemIDs[0])
		},
	} {
		bad, _ := scriptGroupFixture()
		mutate(bad.Data.Group)
		if groupDataOK(bad) {
			t.Fatal("invalid script provenance accepted")
		}
	}
	group, nodes = scriptGroupFixture()
	group.Data.Group.ScriptSource.Kind = "video"
	if groupMembersOK(nodes) {
		t.Fatal("video provenance accepted image member")
	}
	group.Data.Group.ScriptSource = nil
	if !groupDataOK(group) || !groupMembersOK(nodes) {
		t.Fatal("legacy group changed behavior")
	}
}

func TestScriptGroupSourceIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(database.Migrate(ctx, db))
	uid := func() string {
		var b [16]byte
		_, err := rand.Read(b[:])
		must(err)
		b[6], b[8] = b[6]&15|64, b[8]&63|128
		return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	user := "script-group-" + uid()
	password, err := auth.HashPassword("Script group fixture 123!")
	must(err)
	must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: password, Role: "user"}).Error)
	service := New(db.ORM)
	cid, sourceID, a, b, gid, page := uid(), uid(), uid(), uid(), uid(), uid()
	_, err = service.Create(ctx, user, cid, "脚本组来源")
	must(err)
	lease, err := service.Claim(ctx, user, cid, LeaseInput{SessionID: page})
	must(err)
	access := Access{SessionID: page, Generation: lease.Generation}
	sequence := int64(2)
	initialScript := scriptFixture()
	initialScript.Shots[0].ImagePrompt, initialScript.Shots[0].ImagePromptState = "旧图片文本", "stale"
	initialScript.Shots[0].VideoPromptState = "generating"
	initialView := &ScriptView{Mode: "script", HiddenColumns: []string{"sound", "camera"}, Filters: []ScriptTableFilter{{Field: "duration", Operator: "gt", Value: "4"}}}
	source := Node{ID: sourceID, Type: "script", SchemaVersion: 1, Name: "脚本", Size: Size{Width: 880, Height: 430}, Data: Data{Script: initialScript, ScriptView: initialView}}
	image := func(id string) Node {
		return Node{ID: id, Type: "image", SchemaVersion: 1, Name: "分镜", Size: Size{Width: 480, Height: 270}, Data: Data{}}
	}
	sourceItems := []string{source.Data.Script.Shots[0].ID, uid()}
	group := Node{ID: gid, Type: "group", SchemaVersion: 1, Name: "分镜组", Size: Size{Width: 1200, Height: 400}, Data: Data{Group: &GroupData{Members: []string{a, b}, Color: "#9ca3af", ScriptSource: &ScriptGroupSource{NodeID: sourceID, Revision: 1, Sequence: &sequence, Kind: "image", ItemIDs: sourceItems}}}}
	batch := Batch{Access: access, RequestID: uid(), Nodes: NodeBatch{Create: []Node{source, image(a), image(b), group}}}
	first, err := service.Save(ctx, user, cid, batch)
	must(err)
	replay, err := service.Save(ctx, user, cid, batch)
	must(err)
	if first.Canvas.Revision != 1 || replay.Canvas.Revision != 1 {
		t.Fatal("provenance batch idempotency failed")
	}
	document, err := service.Get(ctx, user, cid)
	must(err)
	var restored Node
	for _, node := range document.Nodes {
		if node.ID == gid {
			restored = node
		}
	}
	if !reflect.DeepEqual(restored.Data.Group, group.Data.Group) {
		t.Fatal("script provenance lost on database roundtrip")
	}
	var restoredScript Node
	for _, node := range document.Nodes {
		if node.ID == sourceID {
			restoredScript = node
		}
	}
	if !reflect.DeepEqual(restoredScript.Data.Script, initialScript) || !reflect.DeepEqual(restoredScript.Data.ScriptView, initialView) {
		t.Fatal("prompt states or script view lost on persistence")
	}
	presentation := Data{Script: initialScript, ScriptView: &ScriptView{Mode: "creative", HiddenColumns: []string{}, Filters: []ScriptTableFilter{}}}
	_, err = service.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), BaseRevision: 1, Nodes: NodeBatch{Update: []NodeUpdate{{ID: sourceID, Changes: NodeChanges{Data: &presentation}}}}})
	must(err)
	document, err = service.Get(ctx, user, cid)
	must(err)
	for _, node := range document.Nodes {
		if node.ID == sourceID && (!reflect.DeepEqual(node.Data.Script, initialScript) || node.Data.ScriptView.Mode != "creative") {
			t.Fatal("presentation update changed semantic script or failed to persist")
		}
	}
	next := scriptFixture()
	next.Revision = 2
	next.Shots[0].ID = uid()
	next.Shots[0].Description = "新镜头"
	data := Data{Script: next}
	_, err = service.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), BaseRevision: 2, Nodes: NodeBatch{Update: []NodeUpdate{{ID: sourceID, Changes: NodeChanges{Data: &data}}}}})
	must(err)
	_, err = service.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), BaseRevision: 3, Nodes: NodeBatch{Delete: []string{sourceID}}})
	must(err)
	invalidRequest := uid()
	replacement := Node{ID: sourceID, Type: "text", SchemaVersion: 1, Name: "同ID不同类型", Size: Size{Width: 480, Height: 270}, Data: Data{Text: "x"}}
	if _, err = service.Save(ctx, user, cid, Batch{Access: access, RequestID: invalidRequest, BaseRevision: 4, Nodes: NodeBatch{Create: []Node{replacement}}}); err != ErrInvalid {
		t.Fatal("same-canvas wrong source type accepted", err)
	}
	document, err = service.Get(ctx, user, cid)
	must(err)
	if document.Canvas.Revision != 4 || len(document.Nodes) != 3 {
		t.Fatal("invalid provenance partially committed")
	}
	var receipts int64
	must(db.ORM.Model(&saveRow{}).Where("canvas_id=? AND request_id=?", cid, invalidRequest).Count(&receipts).Error)
	if receipts != 0 {
		t.Fatal("invalid provenance wrote a receipt")
	}
	pruned := *group.Data.Group
	pruned.Members = []string{b}
	provenance := *pruned.ScriptSource
	provenance.ItemIDs = []string{sourceItems[1]}
	pruned.ScriptSource = &provenance
	prunedData := Data{Group: &pruned}
	_, err = service.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), BaseRevision: 4, Nodes: NodeBatch{Delete: []string{a}, Update: []NodeUpdate{{ID: gid, Changes: NodeChanges{Data: &prunedData}}}}})
	must(err)
	document, err = service.Get(ctx, user, cid)
	must(err)
	for _, node := range document.Nodes {
		if node.ID == gid && !reflect.DeepEqual(node.Data.Group, &pruned) {
			t.Fatal("member/item correspondence lost")
		}
	}
}

func TestScriptViewAndPromptStateBoundaries(t *testing.T) {
	for _, state := range []string{"", "none", "synced", "stale", "generating"} {
		doc := scriptFixture()
		doc.Shots[0].ImagePromptState, doc.Shots[0].VideoPromptState = state, state
		if state != "" && state != "none" {
			doc.Shots[0].ImagePrompt, doc.Shots[0].VideoPrompt = "图片文本", "视频文本"
		}
		if !ScriptDocumentOK(doc) {
			t.Fatal("valid track state rejected", state)
		}
	}
	for _, track := range []string{"image", "video"} {
		doc := scriptFixture()
		if track == "image" {
			doc.Shots[0].ImagePromptState = "ready"
		} else {
			doc.Shots[0].VideoPromptState = "user_edited"
		}
		if ScriptDocumentOK(doc) {
			t.Fatal("unknown prompt state accepted", track)
		}
	}
	fresh := func() *ScriptView {
		return &ScriptView{Mode: "script", HiddenColumns: []string{}, Filters: []ScriptTableFilter{}}
	}
	if !scriptViewOK(nil) || !scriptViewOK(fresh()) {
		t.Fatal("legacy/default presentation rejected")
	}
	valid := fresh()
	valid.Mode = "creative"
	valid.HiddenColumns = []string{"imagePrompt", "videoPrompt"}
	valid.Filters = []ScriptTableFilter{{Field: "description", Operator: "contains", Value: strings.Repeat("文", 500)}}
	if !scriptViewOK(valid) {
		t.Fatal("legal view boundary rejected")
	}
	for _, mutate := range []func(*ScriptView){
		func(v *ScriptView) { v.Mode = "assets" },
		func(v *ScriptView) { v.HiddenColumns = nil },
		func(v *ScriptView) { v.Filters = nil },
		func(v *ScriptView) { v.HiddenColumns = []string{"unknown"} },
		func(v *ScriptView) { v.HiddenColumns = []string{"sound", "sound"} },
		func(v *ScriptView) { v.HiddenColumns = make([]string, 13) },
		func(v *ScriptView) { v.Filters = make([]ScriptTableFilter, 13) },
		func(v *ScriptView) {
			v.Filters = []ScriptTableFilter{{Field: "unknown", Operator: "equals", Value: "x"}}
		},
		func(v *ScriptView) {
			v.Filters = []ScriptTableFilter{{Field: "description", Operator: "execute", Value: "x"}}
		},
		func(v *ScriptView) {
			v.Filters = []ScriptTableFilter{{Field: "description", Operator: "contains", Value: strings.Repeat("文", 501)}}
		},
		func(v *ScriptView) {
			v.Filters = []ScriptTableFilter{{Field: "description", Operator: "contains", Value: "a\x00b"}}
		},
	} {
		view := fresh()
		mutate(view)
		if scriptViewOK(view) {
			t.Fatal("invalid view accepted", view)
		}
	}
	node := Node{Type: "image", Data: Data{ScriptView: fresh()}}
	if scriptDataOK(node) {
		t.Fatal("script view accepted on a non-script node")
	}
}

package canvas

import (
	"context"
	"crypto/rand"
	"fmt"
	"net/url"
	"os"
	"strings"
	"testing"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
)

func TestScriptInputProjectionAndConflict(t *testing.T) {
	nodes := map[string]Node{"a": {ID: "a", Type: "text", Name: "第一份", Data: Data{Text: "先发生"}}, "b": {ID: "b", Type: "text", Name: "第二份", Data: Data{Text: "后发生"}}}
	edges := map[string]Edge{"a": {Source: "a", Target: "script", SourcePort: "text", TargetPort: "prompt", Order: 1}, "b": {Source: "b", Target: "script", SourcePort: "text", TargetPort: "prompt", Order: 0}}
	brief, err := scriptInputBrief(" 要求 ", "script", nodes, edges)
	if err != nil || brief != "要求\n\n参考文本 1（第二份）\n后发生\n\n参考文本 2（第一份）\n先发生" {
		t.Fatal("canonical text order lost", err, brief)
	}
	source := Node{ID: "script", Type: "script", Data: Data{Script: scriptFixture()}}
	source.Data.Script.Brief = "要求"
	result := ScriptResult{InputBrief: brief}
	if err := scriptResultInputCurrent(result, source, nodes, edges); err != nil {
		t.Fatal(err)
	}
	changed := nodes["a"]
	changed.Data.Text = "后来的修改"
	nodes["a"] = changed
	if scriptResultInputCurrent(result, source, nodes, edges) != ErrConflict {
		t.Fatal("late upstream text was overwritten")
	}
	if _, err := scriptInputBrief(strings.Repeat("文", 8001), "script", nil, nil); err != ErrInvalid {
		t.Fatal("oversized creative input accepted")
	}
	for _, kind := range []string{"image", "video", "audio"} {
		nodes["a"] = Node{Type: kind}
		if _, err := scriptInputBrief("要求", "script", nodes, edges); err != ErrInvalid {
			t.Fatalf("%s silently ignored during script submission", kind)
		}
	}
}

func TestScriptInputReferencesIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_script_inputs_") {
		t.Fatal("isolated script input database required")
	}
	ctx := context.Background()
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
	user, stranger := "script-input-"+uid(), "script-input-"+uid()
	password, err := auth.HashPassword("Script input fixture 123!")
	must(err)
	for _, id := range []string{user, stranger} {
		must(db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", PasswordHash: password, Role: "user"}).Error)
	}
	s := New(db.ORM)
	cid, secondCanvas, scriptID, textID, imageID, videoID, foreignText, page := uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid()
	_, err = s.Create(ctx, user, cid, "脚本输入")
	must(err)
	_, err = s.Create(ctx, user, secondCanvas, "其他画布")
	must(err)
	lease, err := s.Claim(ctx, user, cid, LeaseInput{SessionID: page})
	must(err)
	access := Access{SessionID: page, Generation: lease.Generation}
	otherPage := uid()
	otherLease, err := s.Claim(ctx, user, secondCanvas, LeaseInput{SessionID: otherPage})
	must(err)
	otherAccess := Access{SessionID: otherPage, Generation: otherLease.Generation}
	text := Node{ID: textID, Type: "text", SchemaVersion: 1, Name: "故事参考", Size: Size{Width: 360, Height: 200}, Data: Data{Text: "冻结的故事文本"}}
	foreign := text
	foreign.ID = foreignText
	_, err = s.Save(ctx, user, secondCanvas, Batch{Access: otherAccess, RequestID: uid(), Nodes: NodeBatch{Create: []Node{foreign}}})
	must(err)
	source := Node{ID: scriptID, Type: "script", SchemaVersion: 1, Name: "脚本", Size: Size{Width: 860, Height: 420}, Data: Data{Script: scriptFixture()}}
	image := Node{ID: imageID, Type: "image", SchemaVersion: 1, Name: "角色参考", Size: Size{Width: 360, Height: 280}}
	video := Node{ID: videoID, Type: "video", SchemaVersion: 1, Name: "视频参考", Size: Size{Width: 360, Height: 280}}
	edge := Edge{ID: uid(), Source: textID, Target: scriptID, SourcePort: "text", TargetPort: "prompt"}
	_, err = s.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), Nodes: NodeBatch{Create: []Node{source, text, image, video}}, Edges: EdgeBatch{Create: []Edge{edge}}})
	must(err)
	var frozen *ScriptDocument
	var brief string
	must(db.ORM.Transaction(func(tx *gorm.DB) error {
		var e error
		frozen, brief, _, e = s.ScriptInputContext(tx, user, cid, scriptID, 1, 1, access, true)
		return e
	}))
	if !strings.Contains(brief, text.Data.Text) || frozen.Brief != source.Data.Script.Brief {
		t.Fatal("text not frozen separately from canonical script")
	}
	for _, test := range []struct {
		user     string
		revision int64
		access   Access
	}{
		{stranger, 1, access}, {user, 0, access}, {user, 1, Access{SessionID: uid(), Generation: lease.Generation}},
	} {
		if e := db.ORM.Transaction(func(tx *gorm.DB) error {
			_, _, _, err := s.ScriptInputContext(tx, test.user, cid, scriptID, test.revision, 1, test.access, true)
			return err
		}); e == nil {
			t.Fatal("unauthorized/stale input snapshot accepted")
		}
	}
	cross := edge
	cross.ID, cross.Source, cross.Order = uid(), foreignText, 1
	if _, err = s.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), BaseRevision: 1, Edges: EdgeBatch{Create: []Edge{cross}}}); err != ErrInvalid {
		t.Fatal("cross-canvas reference accepted", err)
	}
	doc, err := s.Get(ctx, user, cid)
	must(err)
	if doc.Canvas.Revision != 1 || len(doc.Edges) != 1 {
		t.Fatal("invalid edge partially saved")
	}
	newData := text.Data
	newData.Text = "新的故事文本"
	_, err = s.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), BaseRevision: 1, Nodes: NodeBatch{Update: []NodeUpdate{{ID: textID, Changes: NodeChanges{Data: &newData}}}}})
	must(err)
	if !strings.Contains(brief, "冻结的故事文本") || strings.Contains(brief, "新的故事文本") {
		t.Fatal("frozen input changed")
	}
	if _, err = s.PreviewScript(ctx, user, ScriptResult{CanvasID: cid, NodeID: scriptID, Base: frozen, Document: frozen, InputBrief: brief}); err != ErrConflict {
		t.Fatal("late text input did not protect result application", err)
	}
	media := Edge{ID: uid(), Source: imageID, Target: scriptID, SourcePort: "image", TargetPort: "reference-image", Order: 1}
	videoReference := Edge{ID: uid(), Source: videoID, Target: scriptID, SourcePort: "video", TargetPort: "reference-video", Order: 2}
	_, err = s.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), BaseRevision: 2, Edges: EdgeBatch{Create: []Edge{media, videoReference}}})
	must(err)
	if e := db.ORM.Transaction(func(tx *gorm.DB) error {
		_, _, _, err := s.ScriptInputContext(tx, user, cid, scriptID, 3, 1, access, true)
		return err
	}); e != ErrInvalid {
		t.Fatal("unimplemented media understanding was submitted", e)
	}
	must(db.ORM.Transaction(func(tx *gorm.DB) error {
		_, _, _, err := s.ScriptInputContext(tx, user, cid, scriptID, 3, 1, access, false)
		return err
	}))
	out := Edge{ID: uid(), Source: scriptID, Target: imageID, SourcePort: "text", TargetPort: "prompt"}
	if _, err = s.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), BaseRevision: 3, Edges: EdgeBatch{Create: []Edge{out}}}); err != ErrInvalid {
		t.Fatal("script output accepted", err)
	}
}

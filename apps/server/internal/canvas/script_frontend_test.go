package canvas

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/scope"
)

func TestScriptFrontendStateIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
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
	uid := func() string {
		var b [16]byte
		_, e := rand.Read(b[:])
		must(e)
		b[6], b[8] = b[6]&15|64, b[8]&63|128
		return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	owner, other := "frontend-"+uid(), "frontend-"+uid()
	password, e := auth.HashPassword("Script frontend test 123!")
	must(e)
	for _, user := range []string{owner, other} {
		must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: password, Role: "user"}).Error)
		must(scope.EnsurePersonal(db.ORM, user))
	}
	imageID, videoID, foreignID := uid(), uid(), uid()
	for i, id := range []string{imageID, videoID, foreignID} {
		kind, user, ext := "image", owner, "png"
		if i == 1 {
			kind, ext = "video", "mp4"
		}
		if i == 2 {
			user = other
		}
		must(db.ORM.Table(kind + "_assets").Create(map[string]any{
			"id": id, "user_id": user, "scope_id": scope.PersonalID(user),
			"storage_key": id + "." + ext, "content_type": kind + "/" + ext,
			"byte_size": 128, "width": 64, "height": 64}).Error)
	}
	service := New(db.ORM)
	cid, page, sourceID := uid(), uid(), uid()
	_, e = service.Create(ctx, owner, cid, "脚本前端保存")
	must(e)
	lease, e := service.Claim(ctx, owner, cid, LeaseInput{SessionID: page})
	must(e)
	access := Access{SessionID: page, Generation: lease.Generation}
	doc := scriptFixture()
	shot := &doc.Shots[0]
	shot.Emotion, shot.BGM, shot.SFX = "紧张", "低音弦乐", "雨声"
	shot.ReferenceFrame = &ScriptReferenceFrame{AssetID: imageID, ImageNodeID: uid()}
	shot.CharacterDescriptions = map[string]string{doc.Assets[0].ID: "这一镜戴灰围巾"}
	shot.CharacterImages = map[string]*ScriptReferenceFrame{doc.Assets[0].ID: {AssetID: imageID}}
	shot.DialogueLines = []ScriptDialogueLine{{ID: uid(), Kind: "speech", Text: "谁在那里？", CharacterRef: doc.Assets[0].ID}, {ID: uid(), Kind: "voiceover", Text: "他听到了脚步声"}}
	style := "黑白"
	height := float64(300)
	modelID := uid()
	view := &ScriptView{Mode: "creative", HiddenColumns: []string{"sfx"}, Filters: []ScriptTableFilter{}, Generator: &ScriptGenerator{Image: &Generation{ModelID: modelID, TemplateRevision: "saved-v1", Parameters: map[string]any{"ratio": "16:9"}, Drafts: map[string]map[string]any{}}, TextModelID: uid(), TextModelRevision: "text-v1", Style: &style, InputExpanded: true, InputHeight: &height, Durations: map[string]float64{shot.ID: 5}, ImageVersionIDs: map[string]string{shot.ID: imageID}}, MediaVersions: []ScriptMediaVersion{{ID: imageID, AssetID: imageID, ShotID: shot.ID, NodeID: uid(), Kind: "image", CreatedAt: time.Now().UTC().Format(time.RFC3339Nano)}, {ID: videoID, AssetID: videoID, ShotID: shot.ID, NodeID: uid(), Kind: "video", CreatedAt: time.Now().UTC().Format(time.RFC3339Nano), SourceImageVersionID: imageID}}, ActiveVersions: []ScriptActiveVersion{{ShotID: shot.ID, ImageVersionID: imageID, VideoVersionID: videoID}}}
	view.RowColors = map[string]string{shot.ID: "#38bdf8"}
	view.OutputBindings = []ScriptOutputBinding{{NodeID: view.MediaVersions[1].NodeID, ShotID: shot.ID, Kind: "video", SourceImageVersionID: imageID}}
	source := Node{ID: sourceID, Type: "script", SchemaVersion: 1, Name: "脚本", Size: Size{Width: 880, Height: 430}, Data: Data{Script: doc, ScriptView: view}}
	batch := Batch{Access: access, RequestID: uid(), Nodes: NodeBatch{Create: []Node{source}}}
	_, e = service.Save(ctx, owner, cid, batch)
	must(e)
	replay, e := service.Save(ctx, owner, cid, batch)
	must(e)
	if replay.Canvas.Revision != 1 {
		t.Fatal("replay changed revision")
	}
	read := func() Node {
		t.Helper()
		saved, e := service.Get(ctx, owner, cid)
		must(e)
		for _, n := range saved.Nodes {
			if n.ID == sourceID {
				return n
			}
		}
		t.Fatal("source missing")
		return Node{}
	}
	stored := read()
	if !reflect.DeepEqual(stored.Data.Script, doc) || !reflect.DeepEqual(stored.Data.ScriptView, view) {
		t.Fatal("fields/config/version roundtrip lost data")
	}
	if len(stored.ScriptAssets) != 2 {
		t.Fatal("image/video history not hydrated", len(stored.ScriptAssets))
	}
	for _, kind := range []string{"image", "video"} {
		table := "canvas_node_" + kind + "_assets"
		if kind == "image" {
			table = "canvas_node_assets"
		}
		var count int64
		must(db.ORM.Table(table).Where("canvas_id=? AND node_id=?", cid, sourceID).Count(&count).Error)
		if count != 1 {
			t.Fatal("media references not indexed", kind, count)
		}
	}
	changed := source.Data
	raw, _ := json.Marshal(view)
	changed.ScriptView = &ScriptView{}
	must(json.Unmarshal(raw, changed.ScriptView))
	changed.ScriptView.Mode = "script"
	request := Batch{Access: access, BaseRevision: 1, RequestID: uid(), Nodes: NodeBatch{Update: []NodeUpdate{{ID: sourceID, Changes: NodeChanges{Data: &changed}}}}}
	_, e = service.Save(ctx, owner, cid, request)
	must(e)
	if read().Data.Script.Revision != doc.Revision {
		t.Fatal("presentation changed semantic revision")
	}
	invalid := changed
	raw, _ = json.Marshal(changed.ScriptView)
	invalid.ScriptView = &ScriptView{}
	must(json.Unmarshal(raw, invalid.ScriptView))
	invalid.ScriptView.MediaVersions[0].ID, invalid.ScriptView.MediaVersions[0].AssetID = foreignID, foreignID
	invalid.ScriptView.ActiveVersions = nil
	bad := Batch{Access: access, BaseRevision: 2, RequestID: uid(), Nodes: NodeBatch{Create: []Node{{ID: uid(), Type: "text", SchemaVersion: 1, Name: "不得保存", Size: Size{Width: 300, Height: 200}}}, Update: []NodeUpdate{{ID: sourceID, Changes: NodeChanges{Data: &invalid}}}}}
	if _, e = service.Save(ctx, owner, cid, bad); e != ErrInvalid {
		t.Fatal("foreign version accepted", e)
	}
	if !reflect.DeepEqual(read().Data.ScriptView, changed.ScriptView) {
		t.Fatal("rejected batch changed metadata")
	}
	var count int64
	must(db.ORM.Table("canvas_nodes").Where("canvas_id=?", cid).Count(&count).Error)
	if count != 1 {
		t.Fatal("partial write")
	}
	if _, e = service.Get(ctx, other, cid); e == nil {
		t.Fatal("foreign owner read canvas")
	}
	// Fail after node write, inside the video-reference index transaction.
	trigger := "script_frontend_" + strings.ReplaceAll(uid(), "-", "")
	fn := trigger + "_fn"
	must(db.ORM.Exec("CREATE FUNCTION " + fn + "() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.node_id='" + sourceID + "'::uuid THEN RAISE EXCEPTION 'fixture'; END IF; RETURN NEW; END; $$").Error)
	defer db.ORM.Exec("DROP FUNCTION IF EXISTS " + fn + "() CASCADE")
	must(db.ORM.Exec("CREATE TRIGGER " + trigger + " BEFORE INSERT ON canvas_node_video_assets FOR EACH ROW EXECUTE FUNCTION " + fn + "()").Error)
	request.RequestID, request.BaseRevision = uid(), 2
	if _, e = service.Save(ctx, owner, cid, request); e == nil {
		t.Fatal("forced reference failure ignored")
	}
	document, e := service.Get(ctx, owner, cid)
	must(e)
	if document.Canvas.Revision != 2 {
		t.Fatal("failed reference advanced revision")
	}
	must(db.ORM.Exec("DROP TRIGGER " + trigger + " ON canvas_node_video_assets").Error)
	_, e = service.Save(ctx, owner, cid, request)
	must(e)
	if _, e = service.Save(ctx, owner, cid, Batch{Access: access, BaseRevision: 2, RequestID: uid(), Nodes: request.Nodes}); e != ErrConflict {
		t.Fatal("stale revision accepted", e)
	}
	_, e = service.Claim(ctx, owner, cid, LeaseInput{SessionID: uid(), Takeover: true})
	must(e)
	if _, e = service.Save(ctx, owner, cid, Batch{Access: access, BaseRevision: 3, RequestID: uid(), Nodes: request.Nodes}); e == nil {
		t.Fatal("old lease accepted")
	}
	for _, table := range []string{"image_tasks", "agent_runs", "river_job"} {
		must(db.ORM.Table(table).Count(&count).Error)
		if count != 0 {
			t.Fatal("saving started execution", table)
		}
	}
}

func TestScriptFrontendInvalidMetadata(t *testing.T) {
	doc := scriptFixture()
	doc.Shots[0].DialogueLines = []ScriptDialogueLine{{ID: doc.Shots[0].ID, Kind: "speech", Text: "对白", CharacterRef: doc.Shots[0].ID}}
	if ScriptDocumentOK(doc) {
		t.Fatal("non-character speaker accepted")
	}
	view := &ScriptView{Mode: "script", HiddenColumns: []string{}, Filters: []ScriptTableFilter{}, ActiveVersions: []ScriptActiveVersion{{ShotID: doc.Shots[0].ID, ImageVersionID: doc.Assets[0].ID}}}
	if scriptViewOK(view) {
		t.Fatal("unknown active version accepted")
	}
	view.ActiveVersions = nil
	view.Generator = &ScriptGenerator{Durations: map[string]float64{doc.Shots[0].ID: 0}}
	if scriptViewOK(view) {
		t.Fatal("invalid duration accepted")
	}
}

// The canonical result resolver is stubbed; storage, authorization, leases and
// the scriptApply transaction use a real isolated PostgreSQL database.
func TestScriptPromptBatchApplyIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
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
	uid := func() string {
		var b [16]byte
		_, e := rand.Read(b[:])
		must(e)
		b[6], b[8] = b[6]&15|64, b[8]&63|128
		return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	user := "prompt-batch-" + uid()
	password, e := auth.HashPassword("Script batch fixture 123!")
	must(e)
	must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: password, Role: "user"}).Error)
	service := New(db.ORM)
	cid, page, nid, request, model := uid(), uid(), uid(), uid(), uid()
	_, e = service.Create(ctx, user, cid, "提示词分批")
	must(e)
	lease, e := service.Claim(ctx, user, cid, LeaseInput{SessionID: page})
	must(e)
	access := Access{SessionID: page, Generation: lease.Generation}
	doc := scriptFixture()
	mode := "prompts"
	doc.Draft = &ScriptDraftRequest{ProtocolVersion: 2, RequestID: request, ModelID: model, ModelRevision: "v1", Text: "脚本任务：prompts", BaseRevision: doc.Revision, Mode: &mode, ShotIDs: []string{doc.Shots[0].ID}}
	view := &ScriptView{Mode: "script", HiddenColumns: []string{}, Filters: []ScriptTableFilter{}, PromptBatch: &ScriptPromptBatch{ID: uid(), ModelID: model, ModelRevision: "v1", ShotIDs: doc.Draft.ShotIDs, CreatedAt: time.Now().UTC().Format(time.RFC3339Nano), Chunks: []ScriptPromptBatchChunk{{RequestID: request, ShotIDs: doc.Draft.ShotIDs, Status: "submitted", TaskID: uid()}}}}
	source := Node{ID: nid, Type: "script", SchemaVersion: 1, Name: "脚本", Size: Size{Width: 880, Height: 430}, Data: Data{Script: doc, ScriptView: view}}
	_, e = service.Save(ctx, user, cid, Batch{Access: access, RequestID: uid(), Nodes: NodeBatch{Create: []Node{source}}})
	must(e)
	raw, _ := json.Marshal(doc)
	var output ScriptDocument
	must(json.Unmarshal(raw, &output))
	output.Draft = nil
	output.Shots[0].ImagePrompt = "新的图像提示词"
	output.Shots[0].VideoPrompt = "新的视频提示词"
	output.Shots[0].Composed = true
	output.Shots[0].ImagePromptState = "synced"
	output.Shots[0].VideoPromptState = "synced"
	result := ScriptResult{CanvasID: cid, NodeID: nid, Base: doc, Document: &output, UpdatedShotIDs: doc.Draft.ShotIDs}
	service.ScriptResult = func(_ *gorm.DB, owner, rid string) (ScriptResult, error) {
		if owner != user || rid != request {
			return ScriptResult{}, ErrNotFound
		}
		return result, nil
	}
	preview, e := service.PreviewScript(ctx, user, result)
	must(e)
	completed, ok := completedScriptBatchView(source, request)
	if !ok {
		t.Fatal("valid plan cannot complete")
	}
	data := source.Data
	data.Script = preview
	data.ScriptView = completed
	makeBatch := func(d Data) Batch {
		return Batch{Access: access, RequestID: uid(), BaseRevision: 1, ScriptApply: &ScriptApply{NodeID: nid, RequestID: request}, Nodes: NodeBatch{Update: []NodeUpdate{{ID: nid, Changes: NodeChanges{Data: &d}}}}}
	}
	for _, mutate := range []func(*ScriptView){func(v *ScriptView) { v.Mode = "creative" }, func(v *ScriptView) { v.PromptBatch.Chunks[0].TaskID = uid() }, func(v *ScriptView) { v.PromptBatch.ModelRevision = "v2" }, func(v *ScriptView) { v.PromptBatch.Chunks[0].Status = "pending" }} {
		bytes, _ := json.Marshal(completed)
		bad := data
		bad.ScriptView = &ScriptView{}
		must(json.Unmarshal(bytes, bad.ScriptView))
		mutate(bad.ScriptView)
		if _, e = service.Save(ctx, user, cid, makeBatch(bad)); e != ErrConflict {
			t.Fatal("apply accepted unrelated plan mutation", e)
		}
	}
	apply := makeBatch(data)
	saved, e := service.Save(ctx, user, cid, apply)
	must(e)
	replay, e := service.Save(ctx, user, cid, apply)
	must(e)
	if saved.Canvas.Revision != 2 || replay.Canvas.Revision != 2 {
		t.Fatal("apply receipt lost")
	}
	stored, e := service.Get(ctx, user, cid)
	must(e)
	actual := stored.Nodes[0].Data
	if actual.Script.Draft != nil || actual.ScriptView.PromptBatch.Chunks[0].Status != "applied" || actual.Script.Shots[0].ImagePrompt != "新的图像提示词" {
		t.Fatal("result and plan completion did not commit together")
	}
	if source.Data.ScriptView.PromptBatch.Chunks[0].Status != "submitted" {
		t.Fatal("validator mutated frozen plan")
	}
}

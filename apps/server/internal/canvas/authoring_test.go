package canvas

import (
	"context"
	"net/url"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"os"
	"strings"
	"testing"
)

func TestCanvasAuthoringIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_canvas_authoring_") {
		t.Fatal("isolated database required")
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
	user := "canvas-author"
	hash, err := auth.HashPassword("Canvas Fixture 123!")
	must(err)
	must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: hash, Role: "user"}).Error)
	s := New(db.ORM)
	id := func(i string) string { return "ac000000-0000-4000-8000-0000000000" + i }
	cid, session := id("01"), id("02")
	_, err = s.Create(ctx, user, cid, "创作")
	must(err)
	lease, err := s.Claim(ctx, user, cid, LeaseInput{SessionID: session})
	must(err)
	access := Access{SessionID: session, Generation: lease.Generation}
	instruction := "描述参考图"
	size := Size{Width: 320, Height: 220}
	nodes := []Node{
		{ID: id("11"), Name: "图片", Type: "image", SchemaVersion: 1, Size: size,
			Data: Data{Authoring: &Authoring{SVG: "<svg/>"}}},
		{ID: id("12"), Name: "文本", Type: "text", SchemaVersion: 1, Size: size,
			Data: Data{Authoring: &Authoring{Instruction: &instruction, TextModelID: id("09")}}},
		{ID: id("13"), Name: "声音", Type: "audio", SchemaVersion: 1, Size: size},
		{ID: id("14"), Name: "视频", Type: "video", SchemaVersion: 1, Size: size,
			Data: Data{Authoring: &Authoring{VideoMode: "reference", VideoCount: 3,
				Timeline: []TimelineClip{{AssetID: id("31"), AudioID: id("32"), Start: 0.25, End: 2.75}}}}},
	}
	edges := []Edge{
		{ID: id("21"), Source: id("11"), Target: id("12"), SourcePort: "image", TargetPort: "reference-image"},
		{ID: id("22"), Source: id("13"), Target: id("14"), SourcePort: "audio", TargetPort: "reference-audio"},
	}
	batch := Batch{Access: access, RequestID: id("03"), Nodes: NodeBatch{Create: nodes},
		Edges: EdgeBatch{Create: edges}}
	saved, err := s.Save(ctx, user, cid, batch)
	must(err)
	replay, err := s.Save(ctx, user, cid, batch)
	must(err)
	if saved.Canvas.Revision != 1 || replay.Canvas.Revision != 1 {
		t.Fatal("duplicate write")
	}
	invalid := Batch{Access: access, BaseRevision: 1, RequestID: id("04"),
		Nodes: NodeBatch{Delete: []string{id("12")}},
		Edges: EdgeBatch{Create: []Edge{{ID: id("23"), Source: id("13"), Target: id("11"),
			SourcePort: "audio", TargetPort: "reference-audio"}}}}
	if _, err = s.Save(ctx, user, cid, invalid); err == nil {
		t.Fatal("audio to image should roll back")
	}
	stale := Batch{Access: Access{SessionID: session, Generation: lease.Generation + 1},
		BaseRevision: 1, RequestID: id("05"), Nodes: NodeBatch{Delete: []string{id("12")}}}
	if _, err = s.Save(ctx, user, cid, stale); err == nil {
		t.Fatal("wrong lease generation")
	}
	doc, err := s.Get(ctx, user, cid)
	must(err)
	if len(doc.Nodes) != 4 || len(doc.Edges) != 2 || doc.Canvas.Revision != 1 {
		t.Fatal("partial write")
	}
	for _, n := range doc.Nodes {
		if n.Type == "video" && (n.Data.Authoring == nil || n.Data.Authoring.VideoCount != 3 ||
			len(n.Data.Authoring.Timeline) != 1 || n.Data.Authoring.Timeline[0].AudioID != id("32")) {
			t.Fatal("lost video mode")
		}
		if n.Type == "text" && (n.Data.Authoring == nil ||
			n.Data.Authoring.Instruction == nil || *n.Data.Authoring.Instruction != instruction) {
			t.Fatal("lost instruction")
		}
	}
}

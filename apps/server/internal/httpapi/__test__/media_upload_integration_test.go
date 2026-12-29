package httpapitest

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
)

func TestMediaUploadIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	hash, _ := auth.HashPassword("Media fixture password 123!")
	for _, id := range []string{"media-user", "media-other"} {
		if err = db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", Role: "user", PasswordHash: hash}).Error; err != nil {
			t.Fatal(err)
		}
	}
	defer db.ORM.Exec("DELETE FROM users WHERE id IN ('media-user','media-other')")
	accounts := auth.New(db.ORM, "http://127.0.0.1:3132", nil)
	_, user, _ := accounts.Login(ctx, "media-user@example.test", "Media fixture password 123!")
	_, other, _ := accounts.Login(ctx, "media-other@example.test", "Media fixture password 123!")
	store, _ := storage.NewLocal(t.TempDir())
	canvases := canvas.New(db.ORM)
	service := &assets.Service{DB: db.ORM, Storage: store, Canvases: canvases}
	r := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	mediaapi.Register(r, accounts, &generation.Service{DB: db, Storage: store, Canvases: canvases})
	canvasapi.Register(r, accounts, canvases)
	uuid := func(n string) string { return "eee00000-0000-4000-8000-" + strings.Repeat("0", 12-len(n)) + n }
	canvasID, sessionID := uuid("1"), uuid("2")
	if _, err = canvases.Create(ctx, "media-user", canvasID, "视频工具"); err != nil {
		t.Fatal(err)
	}
	lease, err := canvases.Claim(ctx, "media-user", canvasID, canvas.LeaseInput{SessionID: sessionID})
	if err != nil {
		t.Fatal(err)
	}
	in := assets.MediaUploadInput{RequestID: uuid("3"), CanvasID: canvasID, SessionID: sessionID, LeaseGeneration: lease.Generation, Kind: "video", Purpose: "upload"}
	video, err := os.ReadFile("../../storage/testdata/sample.mp4")
	if err != nil {
		t.Fatal(err)
	}
	audio, err := os.ReadFile("../../storage/testdata/sample.mp3")
	if err != nil {
		t.Fatal(err)
	}
	var frame bytes.Buffer
	_ = png.Encode(&frame, image.NewRGBA(image.Rect(0, 0, 320, 180)))
	upload := func(
		input assets.MediaUploadInput, data []byte, token string, csrf bool, want int, segment ...int) assets.Asset {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		raw, _ := json.Marshal(input)
		_ = form.WriteField("input", string(raw))
		if len(segment) == 2 {
			_ = form.WriteField("offset", strconv.Itoa(segment[0]))
			_ = form.WriteField("total", strconv.Itoa(segment[1]))
		}
		file, _ := form.CreateFormFile("file", "media")
		_, _ = file.Write(data)
		_ = form.Close()
		req := httptest.NewRequest("POST", "/api/v1/media-assets/upload", &body)
		req.Header.Set("Content-Type", form.FormDataContentType())
		if token != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		out := httptest.NewRecorder()
		r.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("media upload got %d want %d: %s", out.Code, want, out.Body.String())
		}
		var result assets.Asset
		if want == 201 {
			if err := json.Unmarshal(out.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
		}
		return result
	}
	upload(in, video, "", true, 401)
	upload(in, video, user, false, 403)
	upload(in, video, other, true, 404)
	bad := in
	bad.LeaseGeneration++
	upload(bad, video, user, true, 423)
	bad = in
	bad.CanvasRevision++
	upload(bad, video, user, true, 409)
	upload(in, video[:20], user, true, 400)
	// Exercise real multipart upload, repeated parts and actor isolation with a padded MP4.
	const part = 4 << 20
	padding := make([]byte, part)
	binary.BigEndian.PutUint32(padding, part)
	copy(padding[4:], "free")
	video = append(video, padding...)
	cancelParts := func(token string) {
		t.Helper()
		req := httptest.NewRequest(
			"DELETE", "/api/v1/media-assets/uploads/"+in.RequestID+"/parts",
			strings.NewReader("{}"))
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		out := httptest.NewRecorder()
		r.ServeHTTP(out, req)
		if out.Code != 204 {
			t.Fatalf("cancel parts: %d", out.Code)
		}
	}
	upload(in, video[:part], user, true, 202, 0, len(video))
	cancelParts(user)
	upload(in, video[part:], user, true, 409, part, len(video))
	upload(in, video[:part], user, true, 202, 0, len(video))
	upload(in, video[:part], user, true, 202, 0, len(video))
	cancelParts(other)
	upload(in, video[part:], other, true, 409, part, len(video))
	original := upload(in, video[part:], user, true, 201, part, len(video))
	if original.ByteSize != int64(len(video)) {
		t.Fatal("truncated multipart video")
	}
	collection := assets.CollectionInput{ScopeID: original.ScopeID, Folder: "项目", Tags: []string{"片段"}}
	if err = json.Unmarshal([]byte(`{"items":[{"kind":"video","id":"`+original.ID+`"}]}`), &collection); err != nil {
		t.Fatal(err)
	}
	if err = service.Collect(ctx, "media-user", collection); err != nil {
		t.Fatal(err)
	}
	if err = service.Collect(ctx, "media-other", collection); err == nil {
		t.Fatal("cross-account collection write")
	}
	for _, key := range []string{"项目", "片段", "不存在"} {
		page, err := service.List(ctx, "media-user", original.ScopeID, "video", "", key)
		if err != nil || (len(page.Items) == 1) != (key != "不存在") {
			t.Fatalf("collection filter %q: %d entries, %v", key, len(page.Items), err)
		}
	}
	readReceipt := func(cookie, cid, rid string, status int) assets.Asset {
		t.Helper()
		req := httptest.NewRequest("GET", "/api/v1/media-assets/uploads/"+rid+"?canvasId="+cid, nil)
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
		}
		out := httptest.NewRecorder()
		r.ServeHTTP(out, req)
		if out.Code != status {
			t.Fatalf("receipt status %d, wanted %d: %s", out.Code, status, out.Body.String())
		}
		var result assets.Asset
		if status == 200 {
			if json.Unmarshal(out.Body.Bytes(), &result) != nil {
				t.Fatal("invalid upload receipt")
			}
		}
		return result
	}
	readReceipt("", canvasID, in.RequestID, 401)
	readReceipt(other, canvasID, in.RequestID, 404)
	readReceipt(user, uuid("99"), in.RequestID, 404)
	readReceipt(user, canvasID, uuid("99"), 404)
	if readReceipt(user, canvasID, in.RequestID, 200).ID != original.ID {
		t.Fatal("upload recovery replaced archived media")
	}
	if upload(in, video, user, true, 201).ID != original.ID {
		t.Fatal("duplicate video")
	}
	upload(in, audio, user, true, 400)
	bad = in
	bad.Kind = "audio"
	upload(bad, audio, user, true, 409)
	access := canvas.Access{SessionID: sessionID, Generation: lease.Generation}
	source := canvas.Node{ID: uuid("4"), Type: "video", SchemaVersion: 1, Name: "原视频", Size: canvas.Size{Width: 350, Height: 197}, Data: canvas.Data{AssetID: original.ID}}
	saved, err := canvases.Save(ctx, "media-user", canvasID, canvas.Batch{Access: access, RequestID: uuid("5"), Nodes: canvas.NodeBatch{Create: []canvas.Node{source}}})
	if err != nil {
		t.Fatal(err)
	}
	derived := in
	derived.CanvasRevision = saved.Canvas.Revision
	derived.NodeID = source.ID
	derived.SourceAssetID = original.ID
	derived.RequestID = uuid("6")
	derived.Purpose = "frame"
	derived.Kind = "image"
	bad = derived
	bad.SourceAssetID = uuid("99")
	upload(bad, frame.Bytes(), user, true, 409)
	imageAsset := upload(derived, frame.Bytes(), user, true, 201)
	derived.RequestID = uuid("7")
	derived.Purpose = "trim"
	derived.Kind = "video"
	trimmed := upload(derived, video, user, true, 201)
	derived.RequestID = uuid("8")
	derived.Purpose = "separate-audio"
	derived.Kind = "audio"
	sound := upload(derived, audio, user, true, 201)
	if sound.DurationMS <= 0 {
		t.Fatal("missing uploaded audio duration")
	}
	// All audio assets participate in the account's storage quota.
	if e := platform.CheckStorage(db.ORM, "media-user", platform.ResourcePolicy{AssetCount: 4}, 1); e == nil {
		t.Fatal("audio quota omitted")
	}
	nodes := []canvas.Node{}
	edges := []canvas.Edge{}
	for i, a := range []assets.Asset{imageAsset, trimmed, sound} {
		n := source
		n.ID = []string{uuid("10"), uuid("11"), uuid("12")}[i]
		n.Type = []string{"image", "video", "audio"}[i]
		n.Data.AssetID = a.ID
		nodes = append(nodes, n)
		edges = append(edges, canvas.Edge{ID: []string{uuid("13"), uuid("14"), uuid("15")}[i], Source: source.ID, Target: n.ID, SourcePort: "video", TargetPort: "source-media", Order: 0})
	}
	// A failed index insert rolls back nodes, edges, revision and save receipt together.
	if err = db.ORM.Exec(`CREATE FUNCTION media_reject_index() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture rejection'; END $$ LANGUAGE plpgsql`).Error; err != nil {
		t.Fatal(err)
	}
	if err = db.ORM.Exec(`CREATE TRIGGER media_reject BEFORE INSERT ON canvas_node_audio_assets FOR EACH ROW EXECUTE FUNCTION media_reject_index()`).Error; err != nil {
		t.Fatal(err)
	}
	batch := canvas.Batch{Access: access, RequestID: uuid("16"), BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Create: nodes}, Edges: canvas.EdgeBatch{Create: edges}}
	if _, err = canvases.Save(ctx, "media-user", canvasID, batch); err == nil {
		t.Fatal("expected rollback")
	}
	db.ORM.Exec("DROP TRIGGER media_reject ON canvas_node_audio_assets")
	db.ORM.Exec("DROP FUNCTION media_reject_index()")
	doc, err := canvases.Get(ctx, "media-user", canvasID)
	if err != nil || len(doc.Nodes) != 1 || len(doc.Edges) != 0 || doc.Canvas.Revision != saved.Canvas.Revision {
		t.Fatal("partial canvas save", err)
	}
	if _, err = canvases.Save(ctx, "media-user", canvasID, batch); err != nil {
		t.Fatal(err)
	}
	if _, err = canvases.Save(ctx, "media-user", canvasID, batch); err != nil {
		t.Fatal("save recovery", err)
	}
	doc, err = canvases.Get(ctx, "media-user", canvasID)
	if err != nil || len(doc.Nodes) != 4 || len(doc.Edges) != 3 {
		t.Fatal("media restore", err)
	}
	for _, node := range doc.Nodes {
		if node.Type == "audio" && (node.Result == nil || node.Result.DurationMS != sound.DurationMS) {
			t.Fatal("missing canvas audio duration")
		}
		if node.Result == nil || node.Result.URL == "" || node.Result.ID != node.Data.AssetID {
			t.Fatal("missing authorized asset")
		}
	}
	for _, a := range []assets.Asset{original, imageAsset, trimmed, sound} {
		for _, token := range []string{user, other} {
			req := httptest.NewRequest("GET", a.URL, nil)
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
			req.Header.Set("Range", "bytes=0-9")
			out := httptest.NewRecorder()
			r.ServeHTTP(out, req)
			if token == other {
				if out.Code != 404 {
					t.Fatal("ownership bypass")
				}
			} else if out.Code != 206 || out.Body.Len() != 10 {
				t.Fatal("media range read", out.Code, out.Body.String())
			}
		}
	}
	// Failed upload receipts roll back both metadata and usage counters.
	var before int64
	db.ORM.Table("audio_assets").Where("user_id = ?", "media-user").Count(&before)
	db.ORM.Exec(`CREATE FUNCTION media_reject_receipt() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture rejection'; END $$ LANGUAGE plpgsql`)
	db.ORM.Exec(`CREATE TRIGGER media_reject BEFORE INSERT ON media_upload_requests FOR EACH ROW EXECUTE FUNCTION media_reject_receipt()`)
	rejected := in
	rejected.CanvasRevision = doc.Canvas.Revision
	rejected.Kind = "audio"
	rejected.RequestID = uuid("17")
	if _, err = service.UploadMedia(ctx, "media-user", rejected, audio); err == nil {
		t.Fatal("receipt failure expected")
	}
	db.ORM.Exec("DROP TRIGGER media_reject ON media_upload_requests")
	db.ORM.Exec("DROP FUNCTION media_reject_receipt()")
	var after int64
	db.ORM.Table("audio_assets").Where("user_id = ?", "media-user").Count(&after)
	if before != after {
		t.Fatal("partial upload")
	}
	// A committed response can be recovered after lease takeover. New work cannot.
	if _, err = canvases.Claim(ctx, "media-user", canvasID, canvas.LeaseInput{SessionID: uuid("18"), Takeover: true}); err != nil {
		t.Fatal(err)
	}
	if upload(in, video, user, true, 201).ID != original.ID {
		t.Fatal("lost response unrecoverable")
	}
	rejected.RequestID = uuid("19")
	upload(rejected, audio, user, true, 423)
	var tasks int64
	db.ORM.Model(&generation.Task{}).Where("user_id = ?", "media-user").Count(&tasks)
	if tasks != 0 {
		t.Fatal("local tools created billable task")
	}
}

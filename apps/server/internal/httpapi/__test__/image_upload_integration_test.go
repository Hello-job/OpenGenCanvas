package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	"opengencanvas.local/server/internal/storage"
)

func TestImageCropIntegration(t *testing.T) {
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
	password := "Crop fixture password 123!"
	hash, _ := auth.HashPassword(password)
	for _, id := range []string{"crop-user", "crop-other"} {
		if err = db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", Role: "user", PasswordHash: hash}).Error; err != nil {
			t.Fatal(err)
		}
	}
	defer db.ORM.Exec("DELETE FROM users WHERE id IN ('crop-user','crop-other')")
	accounts := auth.New(db.ORM, "http://127.0.0.1:3132", nil)
	_, user, _ := accounts.Login(ctx, "crop-user@example.test", password)
	_, other, _ := accounts.Login(ctx, "crop-other@example.test", password)
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	canvases := canvas.New(db.ORM)
	service := &assets.Service{DB: db.ORM, Storage: store, Canvases: canvases}
	r := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	mediaapi.Register(r, accounts, &generation.Service{DB: db, Storage: store, Canvases: canvases})
	canvasapi.Register(r, accounts, canvases)
	pngBytes := func(w, h int) []byte {
		var b bytes.Buffer
		if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, w, h))); err != nil {
			t.Fatal(err)
		}
		return b.Bytes()
	}
	const sourceID = "ccc00000-0000-4000-8000-000000000001"
	sourceData := pngBytes(400, 300)
	info, _ := store.Put(sourceID, sourceData)
	source := assets.Asset{ID: sourceID, UserID: "crop-user", StorageBackend: "local", StorageKey: sourceID, ContentType: info.MIME, ByteSize: info.Size, Width: info.Width, Height: info.Height}
	if err = db.ORM.Create(&source).Error; err != nil {
		t.Fatal(err)
	}
	const canvasID = "ccc00000-0000-4000-8000-000000000002"
	const nodeID = "ccc00000-0000-4000-8000-000000000003"
	const sessionID = "ccc00000-0000-4000-8000-000000000004"
	if _, err = canvases.Create(ctx, "crop-user", canvasID, "裁剪验收"); err != nil {
		t.Fatal(err)
	}
	lease, err := canvases.Claim(ctx, "crop-user", canvasID, canvas.LeaseInput{SessionID: sessionID})
	if err != nil {
		t.Fatal(err)
	}
	access := canvas.Access{SessionID: sessionID, Generation: lease.Generation}
	original := canvas.Node{ID: nodeID, Type: "image", SchemaVersion: 1, Name: "原图", Position: canvas.Point{X: 100, Y: 100}, Size: canvas.Size{Width: 350, Height: 262}, Data: canvas.Data{AssetID: sourceID}}
	batch := canvas.Batch{Access: access, RequestID: "ccc00000-0000-4000-8000-000000000005", Nodes: canvas.NodeBatch{Create: []canvas.Node{original}}}
	saved, err := canvases.Save(ctx, "crop-user", canvasID, batch)
	if err != nil {
		t.Fatal(err)
	}
	in := assets.UploadInput{RequestID: "ccc00000-0000-4000-8000-000000000006", CanvasID: canvasID, CanvasRevision: saved.Canvas.Revision, SessionID: sessionID, LeaseGeneration: lease.Generation, NodeID: nodeID, SourceAssetID: sourceID}
	data := pngBytes(120, 80)
	uploadPath := "/api/v1/image-assets/crop"
	upload := func(input assets.UploadInput, data []byte, token string, csrf bool, want int) assets.Asset {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		raw, _ := json.Marshal(input)
		_ = form.WriteField("input", string(raw))
		file, _ := form.CreateFormFile("file", "crop.png")
		_, _ = file.Write(data)
		_ = form.Close()
		req := httptest.NewRequest("POST", uploadPath, &body)
		req.Header.Set("Content-Type", form.FormDataContentType())
		if token != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		response := httptest.NewRecorder()
		r.ServeHTTP(response, req)
		if response.Code != want {
			t.Fatalf("upload: got %d want %d: %s", response.Code, want, response.Body.String())
		}
		var asset assets.Asset
		if want == 201 {
			if err := json.Unmarshal(response.Body.Bytes(), &asset); err != nil {
				t.Fatal(err)
			}
		}
		return asset
	}
	upload(in, data, "", true, 401)
	upload(in, data, user, false, 403)
	upload(in, data, other, true, 404)
	bad := in
	bad.LeaseGeneration++
	upload(bad, data, user, true, 423)
	bad = in
	bad.CanvasRevision++
	upload(bad, data, user, true, 409)
	bad = in
	bad.SourceAssetID = "ccc00000-0000-4000-8000-000000000009"
	upload(bad, data, user, true, 409)
	upload(in, []byte("not a PNG"), user, true, 400)
	upload(in, data[:len(data)/2], user, true, 400)
	upload(in, pngBytes(401, 300), user, true, 400)
	first := upload(in, data, user, true, 201)
	if first.Width != 120 || first.Height != 80 || first.URL != "/api/v1/image-assets/"+first.ID {
		t.Fatal("wrong uploaded metadata")
	}
	again := upload(in, data, user, true, 201)
	if again.ID != first.ID {
		t.Fatal("retry duplicated asset")
	}
	upload(in, pngBytes(121, 80), user, true, 409)
	// Concurrent identical submissions share one committed asset and receipt.
	next := in
	next.RequestID = "ccc00000-0000-4000-8000-000000000010"
	var wg sync.WaitGroup
	ids := make(chan string, 2)
	failures := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			a, e := service.UploadCrop(ctx, "crop-user", next, data)
			ids <- a.ID
			failures <- e
		}()
	}
	wg.Wait()
	close(ids)
	close(failures)
	last := ""
	for id := range ids {
		if last != "" && id != last {
			t.Fatal("concurrent duplicate")
		}
		last = id
	}
	for e := range failures {
		if e != nil {
			t.Fatal(e)
		}
	}
	// Metadata and receipt roll back together if the receipt write fails.
	if err = db.ORM.Exec(`CREATE FUNCTION crop_reject_receipt() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture rejection'; END $$ LANGUAGE plpgsql`).Error; err != nil {
		t.Fatal(err)
	}
	if err = db.ORM.Exec(`CREATE TRIGGER crop_reject BEFORE INSERT ON image_upload_requests FOR EACH ROW EXECUTE FUNCTION crop_reject_receipt()`).Error; err != nil {
		t.Fatal(err)
	}
	var before int64
	db.ORM.Model(&assets.Asset{}).Where("user_id = ?", "crop-user").Count(&before)
	rejected := in
	rejected.RequestID = "ccc00000-0000-4000-8000-000000000011"
	if _, err = service.UploadCrop(ctx, "crop-user", rejected, data); err == nil {
		t.Fatal("expected receipt failure")
	}
	rollbackImport := in
	rollbackImport.NodeID = ""
	rollbackImport.SourceAssetID = ""
	rollbackImport.RequestID = "ccc00000-0000-4000-8000-000000000038"
	if _, err = service.UploadImage(ctx, "crop-user", rollbackImport, data); err == nil {
		t.Fatal("import receipt failure expected")
	}
	rollbackAnnotation := in
	rollbackAnnotation.RequestID = "ccc00000-0000-4000-8000-000000000039"
	if _, err = service.UploadAnnotation(ctx, "crop-user", rollbackAnnotation, sourceData); err == nil {
		t.Fatal("annotation receipt failure expected")
	}
	db.ORM.Exec("DROP TRIGGER crop_reject ON image_upload_requests")
	db.ORM.Exec("DROP FUNCTION crop_reject_receipt()")
	var after int64
	db.ORM.Model(&assets.Asset{}).Where("user_id = ?", "crop-user").Count(&after)
	if before != after {
		t.Fatal("partial asset transaction")
	}
	var receiptCount int64
	db.ORM.Table("image_upload_requests").Where("user_id = ? AND request_id = ?", "crop-user", rejected.RequestID).Count(&receiptCount)
	if receiptCount != 0 {
		t.Fatal("partial receipt")
	}
	// Upload doesn't mutate the source or create a task; the ordinary batch creates one independent node.
	doc, err := canvases.Get(ctx, "crop-user", canvasID)
	if err != nil || len(doc.Nodes) != 1 || doc.Nodes[0].Data.AssetID != sourceID {
		t.Fatal("upload mutated canvas", err)
	}
	var tasks int64
	db.ORM.Model(&generation.Task{}).Where("user_id = ?", "crop-user").Count(&tasks)
	if tasks != 0 {
		t.Fatal("crop created a generation task")
	}
	resultNode := original
	resultNode.ID = "ccc00000-0000-4000-8000-000000000012"
	resultNode.Name = "裁剪-原图"
	resultNode.Data.AssetID = first.ID
	save := func(create []canvas.Node, remove []string, revision int64, suffix int) canvas.BatchResult {
		t.Helper()
		b := canvas.Batch{Access: access, RequestID: fmt.Sprintf("ccc00000-0000-4000-8000-%012d", suffix), BaseRevision: revision, Nodes: canvas.NodeBatch{Create: create, Delete: remove}}
		v, e := canvases.Save(ctx, "crop-user", canvasID, b)
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	created := save([]canvas.Node{resultNode}, nil, doc.Canvas.Revision, 13)
	doc, err = canvases.Get(ctx, "crop-user", canvasID)
	if err != nil || len(doc.Nodes) != 2 {
		t.Fatal("result save failed", err)
	}
	found := false
	for _, n := range doc.Nodes {
		if n.ID == resultNode.ID {
			found = n.Result != nil && n.Result.ID == first.ID && n.Result.Width == 120
		}
	}
	if !found {
		t.Fatal("reload missing authorized asset")
	}
	undone := save(nil, []string{resultNode.ID}, created.Canvas.Revision, 14)
	save([]canvas.Node{resultNode}, nil, undone.Canvas.Revision, 15)
	for _, token := range []string{user, other} {
		req := httptest.NewRequest("GET", first.URL, nil)
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		out := httptest.NewRecorder()
		r.ServeHTTP(out, req)
		if token == other {
			if out.Code != 404 {
				t.Fatal("asset ownership bypass")
			}
		} else if out.Code != 200 || !bytes.Equal(out.Body.Bytes(), data) {
			t.Fatal("crop pixels changed")
		}
	}

	// Ordinary imports do not require a source node. Annotation keeps source ownership and size.
	current, _ := canvases.Get(ctx, "crop-user", canvasID)
	importedInput := assets.UploadInput{RequestID: "ccc00000-0000-4000-8000-000000000030", CanvasID: canvasID, CanvasRevision: current.Canvas.Revision, SessionID: sessionID, LeaseGeneration: lease.Generation}
	uploadPath = "/api/v1/image-assets/upload"
	upload(importedInput, data, "", true, 401)
	upload(importedInput, data, user, false, 403)
	upload(importedInput, data, other, true, 404)
	invalid := importedInput
	invalid.LeaseGeneration++
	upload(invalid, data, user, true, 423)
	invalid = importedInput
	invalid.CanvasRevision++
	upload(invalid, data, user, true, 409)
	invalid = importedInput
	invalid.NodeID = nodeID
	upload(invalid, data, user, true, 400)
	upload(importedInput, data[:len(data)/2], user, true, 400)
	imported := upload(importedInput, data, user, true, 201)
	if upload(importedInput, data, user, true, 201).ID != imported.ID {
		t.Fatal("import retry duplicated asset")
	}
	upload(importedInput, pngBytes(122, 80), user, true, 409)
	var jpegData bytes.Buffer
	_ = jpeg.Encode(&jpegData, image.NewRGBA(image.Rect(0, 0, 100, 100)), nil)
	jpegInput := importedInput
	jpegInput.RequestID = "ccc00000-0000-4000-8000-000000000031"
	if upload(jpegInput, jpegData.Bytes(), user, true, 201).ContentType != "image/jpeg" {
		t.Fatal("JPEG metadata")
	}
	annotatedInput := in
	annotatedInput.CanvasRevision = current.Canvas.Revision
	annotatedInput.RequestID = "ccc00000-0000-4000-8000-000000000032"
	uploadPath = "/api/v1/image-assets/annotation"
	upload(annotatedInput, sourceData, other, true, 404)
	upload(annotatedInput, data, user, true, 400)
	annotated := upload(annotatedInput, sourceData, user, true, 201)
	if upload(annotatedInput, sourceData, user, true, 201).ID != annotated.ID {
		t.Fatal("annotation retry duplicated asset")
	}
	uploadPath = "/api/v1/image-assets/crop"
	upload(annotatedInput, sourceData, user, true, 409)
	importedNode := original
	importedNode.ID = "ccc00000-0000-4000-8000-000000000033"
	importedNode.Data.AssetID = imported.ID
	annotationNode := original
	annotationNode.ID = "ccc00000-0000-4000-8000-000000000034"
	annotationNode.Data.AssetID = annotated.ID
	inserted := save([]canvas.Node{importedNode, annotationNode}, nil, current.Canvas.Revision, 35)
	loaded, e := canvases.Get(ctx, "crop-user", canvasID)
	if e != nil || len(loaded.Nodes) != 4 {
		t.Fatal("import and annotation save", e)
	}
	for _, n := range loaded.Nodes {
		if n.ID == importedNode.ID && (n.Result == nil || n.Result.ID != imported.ID) {
			t.Fatal("import asset restore")
		}
	}
	undoneBoth := save(nil, []string{importedNode.ID, annotationNode.ID}, inserted.Canvas.Revision, 36)
	save([]canvas.Node{importedNode, annotationNode}, nil, undoneBoth.Canvas.Revision, 37)
	uploadPath = "/api/v1/image-assets/upload"
	if upload(importedInput, data, user, true, 201).ID != imported.ID {
		t.Fatal("import response recovery after revision advance")
	}
	uploadPath = "/api/v1/image-assets/crop"
	// A committed receipt can be recovered after takeover, but a new upload cannot use the old lease.
	_, err = canvases.Claim(ctx, "crop-user", canvasID, canvas.LeaseInput{SessionID: "ccc00000-0000-4000-8000-000000000016", Takeover: true})
	if err != nil {
		t.Fatal(err)
	}
	if upload(in, data, user, true, 201).ID != first.ID {
		t.Fatal("lost response unrecoverable after takeover")
	}
	bad = in
	bad.RequestID = "ccc00000-0000-4000-8000-000000000017"
	upload(bad, data, user, true, 423)
	var raw assets.Asset
	if err = db.ORM.First(&raw, "id = ?", first.ID).Error; err != nil || raw.TaskID != "" {
		t.Fatal("independent asset bound to task", err)
	}
	if !errors.Is(db.ORM.First(&assets.Asset{}, "id = ? AND user_id = ?", first.ID, "crop-other").Error, gorm.ErrRecordNotFound) {
		t.Fatal("ownership fixture")
	}
}

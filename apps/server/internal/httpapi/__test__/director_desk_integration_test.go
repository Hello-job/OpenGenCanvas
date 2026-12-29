package httpapitest

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	studioapi "opengencanvas.local/server/internal/httpapi/studio"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/studio"
)

func TestDirectorDeskIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Minute)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	uid := func() string {
		var b [16]byte
		_, _ = rand.Read(b[:])
		b[6] = b[6]&15 | 64
		b[8] = b[8]&63 | 128
		return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	hash, _ := auth.HashPassword("Director fixture 123!")
	for _, id := range []string{"director-user", "director-other"} {
		if e = db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", Role: "user", PasswordHash: hash}).Error; e != nil {
			t.Fatal(e)
		}
	}
	accounts := auth.New(db.ORM, "http://127.0.0.1:3134", nil)
	_, token, e := accounts.Login(ctx, "director-user@example.test", "Director fixture 123!")
	if e != nil {
		t.Fatal(e)
	}
	_, other, _ := accounts.Login(ctx, "director-other@example.test", "Director fixture 123!")
	ms, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{51}, 32)))
	store, _ := storage.NewLocal(t.TempDir())
	canvases := canvas.New(db.ORM)
	gs := generation.New(db, ms, apimart.New(), store)
	gs.Canvases = canvases
	router := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	registerModelRoutes(router, accounts, ms)
	mediaapi.Register(router, accounts, gs)
	canvasapi.Register(router, accounts, canvases)
	agents := &agent.Service{DB: db, Models: ms}
	agentapi.Register(router, accounts, agents)
	studioapi.Register(router, accounts, &studio.Service{DB: db.ORM, Storage: store}, agents)
	request := func(method, path string, body any, session string, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", "application/json")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out
	}
	raw, e := os.ReadFile("../../../../web/tests/fixtures/director.json")
	if e != nil {
		t.Fatal(e)
	}
	var fixture map[string]any
	if e = json.Unmarshal(raw, &fixture); e != nil {
		t.Fatal(e)
	}
	project := fixture["project"].(map[string]any)
	project["timelineFps"] = 25
	project["objects"].([]any)[1].(map[string]any)["animation"] = map[string]any{
		"positionX": []map[string]any{{"time": 0, "value": 0}, {"time": 2, "value": 0.8}},
	}
	raw, e = json.Marshal(fixture)
	if e != nil {
		t.Fatal(e)
	}
	var document canvas.DirectorDeskNodeDocument
	if e = json.Unmarshal(raw, &document); e != nil || !canvas.DirectorDocumentOK(&document) {
		t.Fatal("invalid fixture", e)
	}
	id, nodeID, page := uid(), uid(), uid()
	_, e = canvases.Create(ctx, "director-user", id, "3D 导演台验收")
	if e != nil {
		t.Fatal(e)
	}
	lease, e := canvases.Claim(ctx, "director-user", id, canvas.LeaseInput{SessionID: page})
	if e != nil {
		t.Fatal(e)
	}
	access := canvas.Access{SessionID: page, Generation: lease.Generation}
	node := canvas.Node{ID: nodeID, Type: "director", Name: "3D 导演台", SchemaVersion: 1, Position: canvas.Point{X: 300, Y: 180}, Size: canvas.Size{Width: 420, Height: 236}, Data: canvas.Data{Director: &document}}
	batch := canvas.Batch{RequestID: uid(), Access: access, Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}}
	out := request("POST", "/api/v1/canvases/"+id+"/batch", batch, token, 200)
	var saved canvas.BatchResult
	_ = json.Unmarshal(out.Body.Bytes(), &saved)
	var original, returned any
	_ = json.Unmarshal(raw, &original)
	returnedRaw, _ := json.Marshal(saved.Nodes.Created[0].Data.Director)
	_ = json.Unmarshal(returnedRaw, &returned)
	if !reflect.DeepEqual(original, returned) {
		t.Fatal("save receipt changed director document fields")
	}
	request("GET", "/api/v1/canvases/"+id, nil, other, 404)
	// Invalid scene geometry and unknown URL fields cannot enter persistent node data.
	bad := document
	bad.Project = document.Project
	bad.Project.Scene.Position = canvas.DirectorVector3{1, 2}
	badNode := node
	badNode.Data.Director = &bad
	badBatch := canvas.Batch{RequestID: uid(), Access: access, BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: nodeID, Changes: canvas.NodeChanges{Data: &badNode.Data}}}}}
	request("POST", "/api/v1/canvases/"+id+"/batch", badBatch, token, 400)
	bad.Project = document.Project
	invalidFPS := 27
	bad.Project.TimelineFPS = &invalidFPS
	badBatch.RequestID = uid()
	request("POST", "/api/v1/canvases/"+id+"/batch", badBatch, token, 400)
	bad.Project = document.Project
	bad.Project.Objects = append([]canvas.DirectorSceneObject(nil), document.Project.Objects...)
	bad.Project.Objects[1].Animation = map[string][]canvas.DirectorPropertyKey{"positionX": {{}}}
	badBatch.RequestID = uid()
	request("POST", "/api/v1/canvases/"+id+"/batch", badBatch, token, 400)
	var pic bytes.Buffer
	_ = png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 64, 64)))
	video, e := os.ReadFile("../../storage/testdata/sample.mp4")
	if e != nil {
		t.Fatal(e)
	}
	upload := func(in assets.MediaUploadInput, data []byte, session string, want int) assets.Asset {
		t.Helper()
		var buf bytes.Buffer
		form := multipart.NewWriter(&buf)
		encoded, _ := json.Marshal(in)
		_ = form.WriteField("input", string(encoded))
		file, _ := form.CreateFormFile("file", "director-output")
		_, _ = file.Write(data)
		_ = form.Close()
		req := httptest.NewRequest("POST", "/api/v1/media-assets/upload", &buf)
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", form.FormDataContentType())
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("export got %d want %d: %s", out.Code, want, out.Body.String())
		}
		var a assets.Asset
		_ = json.Unmarshal(out.Body.Bytes(), &a)
		return a
	}
	input := assets.MediaUploadInput{RequestID: uid(), CanvasID: id, CanvasRevision: saved.Canvas.Revision, SessionID: page, LeaseGeneration: lease.Generation, NodeID: nodeID, Kind: "image", Purpose: "director-shot", DocumentUpdatedAt: document.UpdatedAt}
	upload(input, pic.Bytes(), other, 404)
	wrong := input
	wrong.DocumentUpdatedAt = "2020-01-01T00:00:00Z"
	upload(wrong, pic.Bytes(), token, 409)
	wrong = input
	wrong.LeaseGeneration++
	upload(wrong, pic.Bytes(), token, 423)
	asset := upload(input, pic.Bytes(), token, 201)
	repeat := upload(input, pic.Bytes(), token, 201)
	if repeat.ID != asset.ID {
		t.Fatal("export receipt duplicated")
	}
	changed := append(bytes.Clone(pic.Bytes()), 0)
	upload(input, changed, token, 409)
	videoInput := input
	videoInput.RequestID = uid()
	videoInput.Kind = "video"
	videoInput.Purpose = "director-video"
	movie := upload(videoInput, video, token, 201)
	if movie.ContentType != "video/mp4" {
		t.Fatal("video not archived")
	}
	document.Preview = &canvas.DirectorPreview{AssetID: asset.ID}
	document.Project.CameraShots = []canvas.DirectorCameraShot{{ID: "shot-1", CameraID: "camera-1", Name: "截图", AssetID: asset.ID, CreatedAt: time.Now().UTC().Format(time.RFC3339Nano)}}
	document.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
	imageID := uid()
	result := canvas.Node{ID: imageID, Type: "image", Name: "导演台截图", SchemaVersion: 1, Position: canvas.Point{X: 900, Y: 180}, Size: canvas.Size{Width: 270, Height: 270}, Data: canvas.Data{AssetID: asset.ID}}
	resultBatch := canvas.Batch{RequestID: uid(), Access: access, BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Create: []canvas.Node{result}, Update: []canvas.NodeUpdate{{ID: nodeID, Changes: canvas.NodeChanges{Data: &node.Data}}}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{{ID: uid(), Source: nodeID, Target: imageID, SourcePort: "director", TargetPort: "source-media"}}}}
	// Force reference-index failure: source document, new node, edge and revision all roll back.
	for _, query := range []string{`CREATE FUNCTION director_reject_ref() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture rollback'; END $$ LANGUAGE plpgsql`, `CREATE TRIGGER director_reject_ref BEFORE INSERT ON canvas_node_assets FOR EACH ROW EXECUTE FUNCTION director_reject_ref()`} {
		if e = db.ORM.Exec(query).Error; e != nil {
			t.Fatal(e)
		}
	}
	request("POST", "/api/v1/canvases/"+id+"/batch", resultBatch, token, 500)
	_ = db.ORM.Exec("DROP TRIGGER director_reject_ref ON canvas_node_assets").Error
	_ = db.ORM.Exec("DROP FUNCTION director_reject_ref()").Error
	var count int64
	db.ORM.Table("canvas_nodes").Where("canvas_id=? AND id=?", id, imageID).Count(&count)
	if count != 0 {
		t.Fatal("partial exported node survived rollback")
	}
	request("POST", "/api/v1/canvases/"+id+"/batch", resultBatch, token, 200)
	request("POST", "/api/v1/canvases/"+id+"/batch", resultBatch, token, 200)
	doc, e := canvases.Get(ctx, "director-user", id)
	if e != nil {
		t.Fatal(e)
	}
	if len(doc.Edges) != 1 || len(doc.Nodes) != 2 {
		t.Fatal("export graph duplicated")
	}
	for _, n := range doc.Nodes {
		if n.Type == "director" && (len(n.DirectorAssets) != 1 || len(n.Data.Director.Project.CameraPaths) != 1 || n.Data.Director.Project.Objects[1].MotionPath == nil) {
			t.Fatal("director snapshot/assets missing")
		}
	}
	encoded, _ := json.Marshal(node.Data)
	if bytes.Contains(encoded, []byte("/api/")) {
		t.Fatal("access URLs persisted")
	}
	t.Run("personal GLB imports", func(t *testing.T) {
		testDirectorImports(t, router, accounts.PublicURL, token, other, studio.DirectorImportInput{
			CanvasID: id, NodeID: nodeID, RequestID: uid(),
			SessionID: access.SessionID, LeaseGeneration: access.Generation,
			CanvasRevision: doc.Canvas.Revision, DocumentUpdatedAt: document.UpdatedAt, Kind: "prop",
		})
	})
	// Panorama input and its asset reference use the same atomic graph save.
	panoramaID := uid()
	panorama := result
	panorama.ID = panoramaID
	document.Project.Scene.PanoramaAssetID = asset.ID
	panoramaBatch := canvas.Batch{RequestID: uid(), Access: access, BaseRevision: doc.Canvas.Revision, Nodes: canvas.NodeBatch{Create: []canvas.Node{panorama}, Update: []canvas.NodeUpdate{{ID: nodeID, Changes: canvas.NodeChanges{Data: &node.Data}}}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{{ID: uid(), Source: panoramaID, Target: nodeID, SourcePort: "image", TargetPort: "panorama"}}}}
	out = request("POST", "/api/v1/canvases/"+id+"/batch", panoramaBatch, token, 200)
	_ = json.Unmarshal(out.Body.Bytes(), &saved)
	extraPanorama := panorama
	extraPanorama.ID = uid()
	request("POST", "/api/v1/canvases/"+id+"/batch", canvas.Batch{RequestID: uid(), Access: access, BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Create: []canvas.Node{extraPanorama}}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{{ID: uid(), Source: extraPanorama.ID, Target: nodeID, SourcePort: "image", TargetPort: "panorama", Order: 1}}}}, token, 400)
	// Foreign resource references are rejected even through preview and panorama fields.
	foreignID, foreignPage := uid(), uid()
	_, _ = canvases.Create(ctx, "director-other", foreignID, "other")
	foreignLease, _ := canvases.Claim(ctx, "director-other", foreignID, canvas.LeaseInput{SessionID: foreignPage})
	node.ID = uid()
	_, e = canvases.Save(ctx, "director-other", foreignID, canvas.Batch{RequestID: uid(), Access: canvas.Access{SessionID: foreignPage, Generation: foreignLease.Generation}, Nodes: canvas.NodeBatch{Create: []canvas.Node{node}}})
	if !errors.Is(e, canvas.ErrInvalid) {
		t.Fatal("foreign snapshot assets accepted", e)
	}
	if addr := os.Getenv("DIRECTOR_DESK_UI"); addr != "" {
		if !strings.HasPrefix(addr, "127.0.0.1:") {
			t.Fatal("loopback only")
		}
		listener, e := net.Listen("tcp", addr)
		if e != nil {
			t.Fatal(e)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		go func() { _ = server.Serve(listener) }()
		defer server.Close()
		t.Log("DIRECTOR_DESK_UI_READY", id, nodeID)
		for {
			if _, e := os.Stat(os.Getenv("DIRECTOR_DESK_UI_STOP")); e == nil {
				break
			}
			select {
			case <-ctx.Done():
				t.Fatal("fixture timeout")
			case <-time.After(200 * time.Millisecond):
			}
		}
	}
}

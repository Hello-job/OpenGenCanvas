package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestRepaintIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	password := "Image fixture password 123!"
	hash, _ := auth.HashPassword(password)
	for _, role := range []string{"admin", "user", "other"} {
		actual := role
		if actual == "other" {
			actual = "user"
		}
		if e = db.ORM.Create(&auth.User{ID: "repaint-test-" + role, Email: "repaint-" + role + "@example.test", Role: actual, PasswordHash: hash}).Error; e != nil {
			t.Fatal(e)
		}
	}
	defer func() {
		db.ORM.Exec("DELETE FROM users WHERE id LIKE 'repaint-test-%'")
		db.ORM.Exec("DELETE FROM published_models WHERE connection_id IN (SELECT id FROM provider_connections WHERE name = 'Repaint fixture')")
		db.ORM.Exec("DELETE FROM provider_connections WHERE name = 'Repaint fixture'")
	}()
	accounts := auth.New(db.ORM, "http://127.0.0.1:3132", nil)
	_, admin, _ := accounts.Login(ctx, "repaint-admin@example.test", password)
	_, user, _ := accounts.Login(ctx, "repaint-user@example.test", password)
	_, other, _ := accounts.Login(ctx, "repaint-other@example.test", password)
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)))
	var imageBytes bytes.Buffer
	pic := image.NewRGBA(image.Rect(0, 0, 640, 360))
	for y := 0; y < 360; y++ {
		for x := 0; x < 640; x++ {
			pic.Set(x, y, color.RGBA{uint8(x * 255 / 640), uint8(y * 255 / 360), 120, 255})
		}
	}
	_ = png.Encode(&imageBytes, pic)
	// Deliberately change every upstream pixel and its resolution. Only the mask
	// interior may survive into the archived result.
	var generatedBytes bytes.Buffer
	generated := image.NewRGBA(image.Rect(0, 0, 320, 180))
	for y := 0; y < 180; y++ {
		for x := 0; x < 320; x++ {
			generated.Set(x, y, color.RGBA{20, 60, 240, 255})
		}
	}
	_ = png.Encode(&generatedBytes, generated)
	var submits, polls, tests, downloads atomic.Int32
	var expectedReference []byte
	var failAuth atomic.Bool
	upstream := &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
		status, body := 200, ""
		if r.URL.Host == "media.example.com" {
			if r.Header.Get("Authorization") != "" || r.Header.Get("X-Private") != "" {
				t.Error("credentials leaked to CDN")
			}
			if downloads.Add(1) == 1 {
				return nil, errors.New("temporary archive download failure")
			}
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(generatedBytes.Bytes()))}, nil
		}
		if r.URL.Host != "api.apimart.ai" {
			return nil, errors.New("unexpected host")
		}
		// Already accepted jobs must retain the old encrypted credential snapshot after rotation.
		if r.URL.Path != "/v1/balance" && r.Header.Get("Authorization") != "Bearer image-private-key" {
			t.Error("frozen credentials not used")
		}
		switch r.URL.Path {
		case "/v1/balance":
			tests.Add(1)
			if failAuth.Load() {
				body = `{"success":false,"message":"secret-raw-error"}`
			} else {
				body = `{"success":true,"remain_balance":9999}`
			}
		case "/v1/images/generations":
			n := submits.Add(1)
			var input apimart.ImageInput
			_ = json.NewDecoder(r.Body).Decode(&input)
			if len(input.Images) != 1 || !strings.HasPrefix(input.Images[0], "data:image/png;base64,") {
				t.Error("repaint reference missing")
			} else {
				decoded, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(input.Images[0], "data:image/png;base64,"))
				if err != nil || !bytes.Equal(decoded, expectedReference) {
					t.Error("reference transparency changed in transport")
				}
			}
			if !strings.Contains(input.Prompt, "transparent-channel area") || !strings.Contains(input.Prompt, "blue hat") {
				t.Error("repaint prompt missing")
			}
			if input.Prompt == "ambiguous" {
				return nil, errors.New("secret-network-detail")
			}
			if input.Model != "seedream-4.5" || input.Size != "16:9" || input.Resolution != "2K" || input.N != 1 {
				t.Error("wrong upstream request")
			}
			body = fmt.Sprintf(`{"code":200,"data":[{"task_id":"fixture_%d","status":"submitted"}]}`, n)
		default:
			if !strings.HasPrefix(r.URL.Path, "/v1/tasks/fixture_") {
				status = 404
				body = `{}`
			} else {
				polls.Add(1)
				id := strings.TrimPrefix(r.URL.Path, "/v1/tasks/")
				body = fmt.Sprintf(`{"code":200,"data":{"id":%q,"status":"completed","result":{"images":[{"url":["https://media.example.com/image.png?signed=private-url"]}]}}}`, id)
			}
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
	})}}
	mediaPath := os.Getenv("IMAGE_TEST_STORAGE")
	if mediaPath == "" {
		mediaPath = t.TempDir()
	}
	local, e := storage.NewLocal(mediaPath)
	if e != nil {
		t.Fatal(e)
	}
	images := generation.New(db, modelService, upstream, local)
	var logs imageLog
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	queue, e := jobs.New(db, logger, images.Register)
	if e != nil {
		t.Fatal(e)
	}
	images.Queue = queue
	images.Canvases = canvas.New(db.ORM)
	r := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	registerModelRoutes(r, accounts, modelService)
	mediaapi.Register(r, accounts, images)
	canvasapi.Register(r, accounts, canvas.New(db.ORM))
	request := func(method, path string, body any, token string, csrf bool, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if token != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		out := httptest.NewRecorder()
		r.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: got %d want %d %s", method, path, out.Code, want, out.Body.String())
		}
		return out
	}
	var connection models.Connection
	json.Unmarshal(request("POST", "/api/v1/admin/connections", models.ConnectionInput{Name: "Repaint fixture", Provider: "apimart", APIKey: "image-private-key", BaseURL: "https://api.apimart.ai/v1", Enabled: imagePtr(true), Headers: imagePtr([]models.HeaderInput{{Name: "X-Private", Value: "header-secret"}})}, admin, true, 200).Body.Bytes(), &connection)
	var model models.Published
	json.Unmarshal(request("POST", "/api/v1/admin/models", models.ModelInput{ConnectionID: connection.ID, TemplateID: "apimart:seedream-4.5", Enabled: imagePtr(true)}, admin, true, 200).Body.Bytes(), &model)
	publishScenarioModel(t, modelService, model.ID)
	const canvasID = "ddd00000-0000-4000-8000-000000000001"
	const sourceID = "ddd00000-0000-4000-8000-000000000002"
	const originalID = "ddd00000-0000-4000-8000-000000000003"
	const resultID = "ddd00000-0000-4000-8000-000000000004"
	const sessionID = "ddd00000-0000-4000-8000-000000000005"
	const edgeID = "ddd00000-0000-4000-8000-000000000006"
	canvases := images.Canvases
	if _, e = canvases.Create(ctx, "repaint-test-user", canvasID, "重绘验收"); e != nil {
		t.Fatal(e)
	}
	lease, e := canvases.Claim(ctx, "repaint-test-user", canvasID, canvas.LeaseInput{SessionID: sessionID})
	if e != nil {
		t.Fatal(e)
	}
	access := canvas.Access{SessionID: sessionID, Generation: lease.Generation}
	info, e := local.Put(sourceID, imageBytes.Bytes())
	if e != nil {
		t.Fatal(e)
	}
	originalAsset := assets.Asset{ID: sourceID, UserID: "repaint-test-user", StorageBackend: "local", StorageKey: sourceID, ContentType: info.MIME, ByteSize: info.Size, Width: info.Width, Height: info.Height}
	if e = db.ORM.Create(&originalAsset).Error; e != nil {
		t.Fatal(e)
	}
	original := canvas.Node{ID: originalID, Type: "image", SchemaVersion: 1, Name: "原图", Position: canvas.Point{X: 100, Y: 100}, Size: canvas.Size{Width: 480, Height: 270}, Data: canvas.Data{AssetID: sourceID}}
	revision := int64(0)
	seq := 10
	save := func(nodes canvas.NodeBatch, edges canvas.EdgeBatch) canvas.BatchResult {
		t.Helper()
		seq++
		b := canvas.Batch{Access: access, RequestID: fmt.Sprintf("ddd00000-0000-4000-8000-%012d", seq), BaseRevision: revision, Nodes: nodes, Edges: edges}
		var result canvas.BatchResult
		json.Unmarshal(request("POST", "/api/v1/canvases/"+canvasID+"/batch", b, user, true, 200).Body.Bytes(), &result)
		revision = result.Canvas.Revision
		return result
	}
	// Use the service for fixture seed; subsequent writes exercise the real HTTP batch handler.
	seed, e := canvases.Save(ctx, "repaint-test-user", canvasID, canvas.Batch{Access: access, RequestID: "ddd00000-0000-4000-8000-000000000007", Nodes: canvas.NodeBatch{Create: []canvas.Node{original}}})
	if e != nil {
		t.Fatal(e)
	}
	revision = seed.Canvas.Revision
	maskPic := image.NewRGBA(pic.Bounds())
	for y := 0; y < 360; y++ {
		for x := 0; x < 640; x++ {
			if x < 240 || x > 400 || y < 100 || y > 240 {
				maskPic.Set(x, y, pic.At(x, y))
			}
		}
	}
	var masked bytes.Buffer
	png.Encode(&masked, maskPic)
	expectedReference = masked.Bytes()
	input := assets.UploadInput{RequestID: "ddd00000-0000-4000-8000-000000000008", CanvasID: canvasID, CanvasRevision: revision, SessionID: sessionID, LeaseGeneration: lease.Generation, NodeID: originalID, SourceAssetID: sourceID}
	upload := func(path string, in assets.UploadInput, data []byte, token string, csrf bool, want int) assets.Asset {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		raw, _ := json.Marshal(in)
		form.WriteField("input", string(raw))
		file, _ := form.CreateFormFile("file", "repaint.png")
		file.Write(data)
		form.Close()
		req := httptest.NewRequest("POST", path, &body)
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
			t.Fatalf("upload got %d want %d: %s", out.Code, want, out.Body.String())
		}
		var result assets.Asset
		if want == 201 {
			json.Unmarshal(out.Body.Bytes(), &result)
		}
		return result
	}
	path := "/api/v1/image-assets/repaint"
	upload(path, input, expectedReference, "", true, 401)
	upload(path, input, expectedReference, user, false, 403)
	upload(path, input, expectedReference, other, true, 404)
	bad := input
	bad.CanvasRevision++
	upload(path, bad, expectedReference, user, true, 409)
	bad = input
	bad.LeaseGeneration++
	upload(path, bad, expectedReference, user, true, 423)
	upload(path, input, imageBytes.Bytes(), user, true, 400)
	var empty bytes.Buffer
	png.Encode(&empty, image.NewRGBA(pic.Bounds()))
	upload(path, input, empty.Bytes(), user, true, 400)
	upload(path, input, []byte("invalid"), user, true, 400)
	// Asset/receipt writes roll back atomically on failure.
	if e = db.ORM.Exec(`CREATE FUNCTION repaint_reject() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'fixture'; END $$ LANGUAGE plpgsql; CREATE TRIGGER repaint_reject BEFORE INSERT ON image_upload_requests FOR EACH ROW EXECUTE FUNCTION repaint_reject()`).Error; e != nil {
		t.Fatal(e)
	}
	upload(path, input, expectedReference, user, true, 500)
	db.ORM.Exec("DROP TRIGGER repaint_reject ON image_upload_requests; DROP FUNCTION repaint_reject()")
	var count int64
	db.ORM.Table("image_assets").Where("user_id = ?", "repaint-test-user").Count(&count)
	if count != 1 {
		t.Fatal("partial asset write")
	}
	reference := upload(path, input, expectedReference, user, true, 201)
	if upload(path, input, expectedReference, user, true, 201).ID != reference.ID {
		t.Fatal("duplicate upload")
	}
	upload("/api/v1/image-assets/crop", input, expectedReference, user, true, 409)
	node := original
	node.ID = resultID
	node.Name = "重绘-原图"
	node.Data.Prompt = "blue hat"
	node.Data.Repaint = &canvas.RepaintInput{SourceAssetID: sourceID, InputAssetID: reference.ID}
	node.Data.Generation = &canvas.Generation{ModelID: model.ID, TemplateRevision: "apimart-2026-10-22", Parameters: map[string]any{"ratio": "16:9", "resolution": "2K"}, Drafts: map[string]map[string]any{}}
	edge := canvas.Edge{ID: edgeID, Source: originalID, Target: resultID, SourcePort: "image", TargetPort: "reference-image", Order: 0}
	save(canvas.NodeBatch{Create: []canvas.Node{node}}, canvas.EdgeBatch{Create: []canvas.Edge{edge}})
	db.ORM.Table("canvas_node_assets").Where("canvas_id = ? AND node_id = ?", canvasID, resultID).Count(&count)
	if count != 2 {
		t.Fatal("missing repaint asset references")
	}
	var resolved canvas.ExecutionInput
	if e = db.ORM.Transaction(func(tx *gorm.DB) error {
		var err error
		resolved, err = canvases.Execution(tx, "repaint-test-user", canvasID, resultID, revision, access)
		return err
	}); e != nil {
		t.Fatal(e)
	}
	in := generation.Input{CanvasID: canvasID, CanvasRevision: revision, SessionID: sessionID, LeaseGeneration: lease.Generation, RequestID: "ddd00000-0000-4000-8000-000000000009", NodeID: resultID, ModelID: resolved.ModelID, TemplateRevision: resolved.TemplateRevision, Prompt: resolved.Prompt, Parameters: resolved.Parameters, InputAssetIDs: resolved.InputAssetIDs}
	tampered := in
	tampered.InputAssetIDs = []string{sourceID}
	request("POST", "/api/v1/image-tasks", tampered, user, true, 409)
	request("POST", "/api/v1/image-tasks", in, other, true, 404)
	var task generation.Task
	json.Unmarshal(request("POST", "/api/v1/image-tasks", in, user, true, 201).Body.Bytes(), &task)
	var repeated generation.Task
	json.Unmarshal(request("POST", "/api/v1/image-tasks", in, user, true, 201).Body.Bytes(), &repeated)
	if repeated.ID != task.ID {
		t.Fatal("duplicate task")
	}
	// Undo before completion: the worker must never recreate the deleted result node.
	save(canvas.NodeBatch{Delete: []string{resultID}}, canvas.EdgeBatch{})
	if e = queue.Start(ctx); e != nil {
		t.Fatal(e)
	}
	defer queue.StopAndCancel(context.Background())
	deadline := time.Now().Add(25 * time.Second)
	for time.Now().Before(deadline) {
		task, _ = images.Get(ctx, "repaint-test-user", task.ID)
		if task.Status == "succeeded" {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if task.Status != "succeeded" || task.Result == nil || submits.Load() != 1 {
		t.Fatalf("repaint task failed %s %s", task.Status, task.ErrorCode)
	}
	if downloads.Load() < 2 {
		t.Fatal("archive retry not exercised")
	}
	archived, e := local.Read(task.Result.StorageKey)
	if e != nil {
		t.Fatal(e)
	}
	composite, e := png.Decode(bytes.NewReader(archived))
	if e != nil || composite.Bounds() != pic.Bounds() {
		t.Fatal("result dimensions not restored", e)
	}
	for y := 0; y < 360; y++ {
		for x := 0; x < 640; x++ {
			if x >= 240 && x <= 400 && y >= 100 && y <= 240 {
				continue
			}
			if composite.At(x, y) != pic.At(x, y) {
				// PNG may use a different Color implementation; compare premultiplied channels.
				r, g, b, a := composite.At(x, y).RGBA()
				sr, sg, sb, sa := pic.At(x, y).RGBA()
				if r != sr || g != sg || b != sb || a != sa {
					t.Fatalf("unmasked pixel changed at %d,%d", x, y)
				}
			}
		}
	}
	center := color.NRGBAModel.Convert(composite.At(320, 180)).(color.NRGBA)
	boundary := color.NRGBAModel.Convert(composite.At(240, 180)).(color.NRGBA)
	if center != (color.NRGBA{20, 60, 240, 255}) || boundary.B <= 120 || boundary.B >= 240 {
		t.Fatal("masked center/feather incorrect", center, boundary)
	}
	// Terminal retry does not redownload/recompose or submit a new paid request.
	beforeDownloads := downloads.Load()
	worker := generation.Worker{Service: images}
	if e = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}}); e != nil {
		t.Fatal(e)
	}
	if downloads.Load() != beforeDownloads || submits.Load() != 1 {
		t.Fatal("terminal retry repeated work")
	}
	doc, e := canvases.Get(ctx, "repaint-test-user", canvasID)
	if e != nil || len(doc.Nodes) != 1 || len(doc.Edges) != 0 || doc.Nodes[0].Data.AssetID != sourceID {
		t.Fatal("worker changed original or revived node", e)
	}
	// Redo restores the accepted binding, then result reconciliation saves the completed image.
	node.TaskID = task.ID
	save(canvas.NodeBatch{Create: []canvas.Node{node}}, canvas.EdgeBatch{Create: []canvas.Edge{edge}})
	node.Data.AssetID = task.Result.ID
	change := canvas.NodeChanges{Data: &node.Data}
	save(canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: resultID, Changes: change}}}, canvas.EdgeBatch{})
	doc, e = canvases.Get(ctx, "repaint-test-user", canvasID)
	if e != nil {
		t.Fatal(e)
	}
	for _, n := range doc.Nodes {
		if n.ID == resultID && (n.Result == nil || n.Result.ID != task.Result.ID || n.Data.Repaint.InputAssetID != reference.ID) {
			t.Fatal("reload lost result or repaint input")
		}
	}
	// Other-account references are rejected atomically, before any new node persists.
	foreign := originalAsset
	foreign.ID = "ddd00000-0000-4000-8000-000000000090"
	foreign.UserID = "repaint-test-other"
	// A new personal resource must derive its own scope, not clone the source ownership.
	foreign.ScopeID = ""
	foreign.StorageKey = foreign.ID
	if e = db.ORM.Create(&foreign).Error; e != nil {
		t.Fatal(e)
	}
	if foreign.ScopeID != "personal:repaint-test-other" {
		t.Fatal("foreign fixture retained the original scope")
	}
	badNode := node
	badNode.ID = "ddd00000-0000-4000-8000-000000000091"
	badNode.TaskID = ""
	badNode.Data.Repaint = &canvas.RepaintInput{SourceAssetID: sourceID, InputAssetID: foreign.ID}
	_, e = canvases.Save(ctx, "repaint-test-user", canvasID, canvas.Batch{Access: access, RequestID: "ddd00000-0000-4000-8000-000000000092", BaseRevision: revision, Nodes: canvas.NodeBatch{Create: []canvas.Node{badNode}}})
	if !errors.Is(e, canvas.ErrInvalid) {
		t.Fatal("foreign repaint asset accepted", e)
	}
	_, e = canvases.Claim(ctx, "repaint-test-user", canvasID, canvas.LeaseInput{SessionID: "ddd00000-0000-4000-8000-000000000093", Takeover: true})
	if e != nil {
		t.Fatal(e)
	}
	if upload(path, input, expectedReference, user, true, 201).ID != reference.ID {
		t.Fatal("committed receipt inaccessible")
	}
	input.RequestID = "ddd00000-0000-4000-8000-000000000094"
	input.CanvasRevision = revision
	upload(path, input, expectedReference, user, true, 423)
}

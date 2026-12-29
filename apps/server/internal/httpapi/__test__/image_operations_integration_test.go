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
	"image/color"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/riverqueue/river"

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
	toolsapi "opengencanvas.local/server/internal/httpapi/tools"
	"opengencanvas.local/server/internal/imagetools"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestImageOperationsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err := database.Ready(ctx, db); err != nil {
		t.Fatal("image output schema is not ready", err)
	}
	uid := func() string {
		var b [16]byte
		if _, err := rand.Read(b[:]); err != nil {
			t.Fatal(err)
		}
		b[6] = b[6]&15 | 64
		b[8] = b[8]&63 | 128
		return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	hash, _ := auth.HashPassword("Image operations fixture 123!")
	for _, user := range []string{"image-operations-user", "image-operations-other"} {
		if err := db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", Role: "user", PasswordHash: hash}).Error; err != nil {
			t.Fatal(err)
		}
	}
	public := "http://127.0.0.1:3134"
	accounts := auth.New(db.ORM, public, nil)
	_, token, _ := accounts.Login(ctx, "image-operations-user@example.test", "Image operations fixture 123!")
	_, otherToken, _ := accounts.Login(ctx, "image-operations-other@example.test", "Image operations fixture 123!")
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{11}, 32)))
	yes := true
	connection, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{Name: "Image operations fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "operations-fixture-secret", Enabled: &yes})
	if err != nil {
		t.Fatal(err)
	}
	published, err := modelService.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: "apimart:seedream-5-0-pro", Enabled: &yes})
	if err != nil {
		t.Fatal(err)
	}
	publishScenarioModel(t, modelService, published.ID)
	catalog, err := modelService.Public(ctx)
	if err != nil || len(catalog) == 0 {
		t.Fatal(err)
	}
	var model models.PublicModel
	for _, m := range catalog {
		if m.ID == published.ID {
			model = m
		}
	}
	if len(model.ImageOperations) != 4 {
		t.Fatal("reviewed operations not published")
	}
	encode := func(img image.Image) []byte {
		var b bytes.Buffer
		if err := png.Encode(&b, img); err != nil {
			t.Fatal(err)
		}
		return b.Bytes()
	}
	sourceImage := image.NewNRGBA(image.Rect(0, 0, 960, 540))
	for y := 0; y < 540; y++ {
		for x := 0; x < 960; x++ {
			sourceImage.Set(x, y, color.NRGBA{R: 240, G: uint8(x % 200), B: 30, A: 255})
		}
	}
	sourceBytes := encode(sourceImage)
	base := image.NewNRGBA(image.Rect(0, 0, 512, 512))
	for y := 0; y < 512; y++ {
		for x := 0; x < 512; x++ {
			base.Set(x, y, color.NRGBA{B: 200, A: 255})
		}
	}
	layer := image.NewNRGBA(image.Rect(0, 0, 128, 128))
	for y := 16; y < 112; y++ {
		for x := 16; x < 112; x++ {
			layer.Set(x, y, color.NRGBA{G: 210, A: 255})
		}
	}
	second := image.NewNRGBA(image.Rect(0, 0, 128, 128))
	for y := 24; y < 104; y++ {
		for x := 24; x < 104; x++ {
			second.Set(x, y, color.NRGBA{R: 200, B: 180, A: 255})
		}
	}
	imageBytes := map[string][]byte{"/base.png": encode(base), "/first.png": encode(layer), "/second.png": encode(second), "/expand.png": encode(base)}
	var wirePrompt atomic.Value
	var submits atomic.Int32
	var failDownload atomic.Bool
	var opaqueForeground atomic.Bool
	var mismatchedCanvas atomic.Bool
	var ambiguous atomic.Bool
	nanoLayer := image.NewNRGBA(base.Bounds())
	nanoLayer.SetNRGBA(200, 300, color.NRGBA{R: 230, A: 255})
	imageBytes["/aligned.png"] = encode(nanoLayer)
	var mu sync.Mutex
	kinds := map[string]string{}
	upstream := &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		response := func(body string) *http.Response {
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}
		}
		if req.URL.Host == "outputs.example.com" {
			if req.Header.Get("Authorization") != "" {
				t.Error("provider authentication leaked to output download")
			}
			if req.URL.Path == "/first.png" && failDownload.Load() {
				return nil, errors.New("simulated output download failure")
			}
			data, ok := imageBytes[req.URL.Path]
			if req.URL.Path == "/aligned.png" && mismatchedCanvas.Load() {
				data = imageBytes["/first.png"]
			}
			if req.URL.Path == "/first.png" && opaqueForeground.Load() {
				data = imageBytes["/base.png"]
			}
			if !ok {
				return nil, errors.New("unexpected output")
			}
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(data))}, nil
		}
		if req.Header.Get("Authorization") != "Bearer operations-fixture-secret" {
			t.Error("frozen authentication changed")
		}
		switch req.URL.Path {
		case "/v1/uploads/images":
			reader, err := req.MultipartReader()
			if err != nil {
				return nil, err
			}
			part, err := reader.NextPart()
			if err != nil {
				return nil, err
			}
			data, err := io.ReadAll(part)
			if err != nil {
				return nil, err
			}
			prepared, _, err := image.Decode(bytes.NewReader(data))
			if err != nil {
				return nil, err
			}
			if prepared.Bounds().Dx() == 1200 && prepared.Bounds().Dy() == 720 {
				if color.NRGBAModel.Convert(prepared.At(80, 90)) != color.NRGBAModel.Convert(sourceImage.At(0, 0)) {
					t.Error("prepared expansion lost placement")
				}
				_, _, _, a := prepared.At(0, 0).RGBA()
				if a != 0 {
					t.Error("expansion padding was not transparent")
				}
			}
			return response(`{"url":"https://refs.example.com/source.png"}`), nil
		case "/v1/images/generations":
			n := submits.Add(1)
			if ambiguous.Load() {
				return nil, errors.New("simulated unknown POST")
			}
			var body map[string]any
			if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
				return nil, err
			}
			wirePrompt.Store(fmt.Sprint(body["prompt"]))
			kind := "expand"
			if body["background"] == "transparent" {
				kind = "layer-redraw"
				if body["size"] != "2K" {
					t.Error("transparent redraw size was not applied")
				}
			}
			if body["layer_decomposition"] == true {
				kind = "cutout"
				if body["model"] == "gemini-nano-banana-3" {
					kind = "nano"
					if body["size"] != nil || body["background"] != nil || body["resolution"] != "1K" ||
						body["n"] != float64(1) || body["image_urls"] == nil || body["prompt"] == "" {
						t.Error("invalid Nano Banana 3 decomposition", body)
					}
				} else if body["size"] != "auto" {
					t.Error("cutout ratio was incorrectly forwarded")
				}
			}
			if body["output_format"] != "png" && !strings.Contains(fmt.Sprint(body["prompt"]), "recipe verification") {
				t.Error("operation format not frozen")
			}
			id := fmt.Sprintf("operation_%d", n)
			mu.Lock()
			kinds[id] = kind
			mu.Unlock()
			return response(fmt.Sprintf(`{"code":200,"data":[{"task_id":%q}]}`, id)), nil
		default:
			if strings.HasPrefix(req.URL.Path, "/v1/tasks/") {
				id := strings.TrimPrefix(req.URL.Path, "/v1/tasks/")
				mu.Lock()
				kind := kinds[id]
				mu.Unlock()
				result := `{"images":[{"url":["https://outputs.example.com/expand.png"]}]}`
				if kind == "layer-redraw" {
					result = `{"images":[{"url":["https://outputs.example.com/first.png"]}]}`
				}
				if kind == "nano" {
					result = `{"images":[{"url":["https://outputs.example.com/base.png"]},
{"url":["https://outputs.example.com/aligned.png"]}]}`
				}
				if kind == "cutout" {
					result = `{"images":[{"url":["https://outputs.example.com/base.png","https://outputs.example.com/first.png","https://outputs.example.com/second.png"],"sizes":["512x512","128x128","128x128"],"layer_decomposition":true,"layers":[{"z_index":0},{"z_index":1,"name":"主体一","bounding_box":{"normalized":[10,20,250,260]}},{"z_index":2,"name":"主体二","bounding_box":{"normalized":[500,500,750,750]}}]}]}`
				}
				return response(fmt.Sprintf(`{"code":200,"data":{"id":%q,"status":"completed","result":%s}}`, id, result)), nil
			}
			return nil, errors.New("unexpected upstream route")
		}
	})}}
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	service := generation.New(db, modelService, upstream, store)
	canvases := canvas.New(db.ORM)
	service.Canvases = canvases
	queue, err := jobs.New(db, slog.New(slog.NewTextHandler(io.Discard, nil)), service.Register)
	if err != nil {
		t.Fatal(err)
	}
	service.Queue = queue
	router := httpapi.New(
		func(context.Context) error { return nil },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	registerModelRoutes(router, accounts, modelService)
	mediaapi.Register(router, accounts, service)
	toolsapi.Register(router, accounts, service)
	canvasapi.Register(router, accounts, canvases)
	request := func(method, path string, body any, session string, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if session != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
		}
		req.Header.Set("Origin", public)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out
	}
	sourceID := uid()
	object, err := store.PutObject(ctx, nil, sourceID, sourceBytes, false)
	if err != nil {
		t.Fatal(err)
	}
	source := assets.Asset{ID: sourceID, UserID: "image-operations-user", StorageBackend: object.Backend, StorageKey: object.Key, ContentType: object.MIME, ByteSize: object.Size, Width: object.Width, Height: object.Height}
	if err := db.ORM.Create(&source).Error; err != nil {
		t.Fatal(err)
	}
	makeCanvasWithModel := func(kind string, model models.PublicModel) (generation.Input, canvas.Access) {
		t.Helper()
		canvasID, sessionID := uid(), uid()
		if _, err := canvases.Create(ctx, "image-operations-user", canvasID, "图片操作验收"); err != nil {
			t.Fatal(err)
		}
		lease, err := canvases.Claim(ctx, "image-operations-user", canvasID, canvas.LeaseInput{SessionID: sessionID})
		if err != nil {
			t.Fatal(err)
		}
		access := canvas.Access{SessionID: sessionID, Generation: lease.Generation}
		sourceNode, resultNode := uid(), uid()
		op := &canvas.ImageOperation{Kind: kind, SourceAssetID: sourceID}
		if kind == "expand" {
			op.Frame = &canvas.ExpandFrame{Width: 1200, Height: 720, X: 80, Y: 90}
		}
		nodes := []canvas.Node{{ID: sourceNode, Type: "image", SchemaVersion: 1, Name: "原图", Size: canvas.Size{Width: 480, Height: 270}, Data: canvas.Data{AssetID: sourceID}}, {ID: resultNode, Type: "image", SchemaVersion: 1, Name: "结果", Position: canvas.Point{X: 650}, Size: canvas.Size{Width: 480, Height: 270}, Data: canvas.Data{Prompt: "保持主体，自然处理", ImageOperation: op, Generation: &canvas.Generation{ModelID: model.ID, TemplateRevision: model.Revision, Parameters: map[string]any{"ratio": "16:9", "resolution": "1K"}, Drafts: map[string]map[string]any{}}}}}
		batch := canvas.Batch{Access: access, RequestID: uid(), Nodes: canvas.NodeBatch{Create: nodes}, Edges: canvas.EdgeBatch{Create: []canvas.Edge{{ID: uid(), Source: sourceNode, Target: resultNode, SourcePort: "image", TargetPort: "reference-image"}}}}
		saved, err := canvases.Save(ctx, "image-operations-user", canvasID, batch)
		if err != nil {
			t.Fatal(err)
		}
		return generation.Input{CanvasID: canvasID, CanvasRevision: saved.Canvas.Revision, SessionID: sessionID, LeaseGeneration: lease.Generation, RequestID: uid(), NodeID: resultNode, ModelID: model.ID, TemplateRevision: model.Revision, Prompt: nodes[1].Data.Prompt, Parameters: nodes[1].Data.Generation.Parameters, InputAssetIDs: []string{sourceID}, ImageOperation: op}, access
	}
	makeCanvas := func(kind string) (generation.Input, canvas.Access) {
		t.Helper()
		return makeCanvasWithModel(kind, model)
	}
	worker := &generation.Worker{Service: service}
	tick := func(id string) {
		t.Helper()
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: id}})
	}
	get := func(id string) generation.Task {
		t.Helper()
		task, err := service.Get(ctx, "image-operations-user", id)
		if err != nil {
			t.Fatal(err)
		}
		return task
	}

	t.Run("style picker favorites and recent activity are account scoped", func(t *testing.T) {
		path := "/api/v1/tools/image-generator/style-library"
		styleID := generation.ImageStyles()[0].ID
		for _, action := range []string{"favorite", "use", "unfavorite"} {
			request("PUT", path+"/"+styleID, map[string]string{"action": action}, token, 204)
		}
		read := func(cookie string) []generation.ImageStyleEntry {
			t.Helper()
			var v struct {
				Entries []generation.ImageStyleEntry `json:"entries"`
			}
			if e := json.Unmarshal(request("GET", path, nil, cookie, 200).Body.Bytes(), &v); e != nil {
				t.Fatal(e)
			}
			return v.Entries
		}
		entries := read(token)
		if len(entries) != 1 || entries[0].Favorite || entries[0].LastUsedAt == nil || entries[0].StyleID != styleID {
			t.Fatal("invalid picker state")
		}
		if len(read(otherToken)) != 0 {
			t.Fatal("another account could read picker activity")
		}
		request("PUT", path+"/missing", map[string]string{"action": "favorite"}, token, 400)
	})
	t.Run("private recipe, batch atomicity and editable layers", func(t *testing.T) {
		input, access := makeCanvas("expand")
		verifyCanvasRecipes(t, ctx, canvases, input, access, uid, request, token, tick, get, &wirePrompt)
	})
	t.Run("multi outputs remain hidden until archived and recovery does not generate twice", func(t *testing.T) {
		input, access := makeCanvas("cutout")
		stale := input
		stale.CanvasRevision--
		request("POST", "/api/v1/image-tasks", stale, token, 409)
		stale = input
		stale.LeaseGeneration++
		request("POST", "/api/v1/image-tasks", stale, token, 423)
		stale = input
		stale.ImageOperation = &canvas.ImageOperation{Kind: "cutout", SourceAssetID: uid()}
		request("POST", "/api/v1/image-tasks", stale, token, 409)
		var task generation.Task
		json.Unmarshal(request("POST", "/api/v1/image-tasks", input, token, 201).Body.Bytes(), &task)
		var reservation platform.Reservation
		if err := db.ORM.First(&reservation, "task_id=?", task.ID).Error; err != nil || reservation.AssetCount != 17 {
			t.Fatal("cutout output quota was not reserved atomically", err)
		}
		before := submits.Load()
		var jobCount int64
		db.ORM.Table("river_job").Where("args->>'taskId'=?", task.ID).Count(&jobCount)
		if jobCount != 1 {
			t.Fatal("task and River job were not accepted together")
		}
		request("GET", "/api/v1/image-tasks/"+task.ID, nil, otherToken, 404)
		tick(task.ID)
		tick(task.ID)
		failDownload.Store(true)
		tick(task.ID)
		pending := get(task.ID)
		if pending.Status != "saving" || len(pending.Outputs) != 0 || pending.Result != nil {
			t.Fatal("partial archive exposed success", pending.Status)
		}
		var staged int64
		db.ORM.Table("image_task_outputs").Where("task_id=?", task.ID).Count(&staged)
		if staged != 1 {
			t.Fatal("successful base output checkpoint was not retained")
		}
		policy := platform.Defaults().Resource
		policy.AssetCount = 4
		if err := platform.CheckStorage(db.ORM, "image-operations-user", policy, 1); !errors.Is(err, platform.ErrQuota) {
			t.Fatal("partial outputs plus remaining reservations were not counted", err)
		}
		failDownload.Store(false)
		tick(task.ID)
		done := get(task.ID)
		if done.Status != "succeeded" || len(done.Outputs) != 3 || done.Result == nil || done.Result.ID != done.Outputs[1].Asset.ID || done.Outputs[1].Role != "foreground" {
			t.Fatal("cutout defaulted to the base or lost outputs", done.Status)
		}
		if submits.Load() != before+1 {
			t.Fatal("archival retried the billing POST")
		}
		tick(task.ID)
		if submits.Load() != before+1 {
			t.Fatal("terminal worker regenerated")
		}
		repeated := request("POST", "/api/v1/image-tasks", input, token, 201)
		var same generation.Task
		json.Unmarshal(repeated.Body.Bytes(), &same)
		if same.ID != task.ID {
			t.Fatal("receipt created another task")
		}
		changed := input
		changed.Prompt = "different"
		request("POST", "/api/v1/image-tasks", changed, token, 409)
		document, err := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		if err != nil {
			t.Fatal(err)
		}
		var node canvas.Node
		for _, n := range document.Nodes {
			if n.ID == input.NodeID {
				node = n
			}
		}
		node.Data.AssetID = done.Outputs[2].Asset.ID
		node.Data.OutputSelection = &canvas.OutputSelection{TaskID: task.ID, AssetID: node.Data.AssetID}
		selected, err := canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: document.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}})
		if err != nil {
			t.Fatal(err)
		}
		restored, err := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		if err != nil {
			t.Fatal(err)
		}
		for _, n := range restored.Nodes {
			if n.ID == node.ID && (n.Result == nil || n.Result.ID != done.Outputs[2].Asset.ID) {
				t.Fatal("selected output did not persist")
			}
		}
		node.Data.AssetID = done.Outputs[0].Asset.ID
		node.Data.OutputSelection = &canvas.OutputSelection{TaskID: task.ID, AssetID: node.Data.AssetID}
		_, err = canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: selected.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}})
		if !errors.Is(err, canvas.ErrInvalid) {
			t.Fatal("base image was accepted as a cutout selection", err)
		}
		node.Data.AssetID = sourceID
		node.Data.OutputSelection.AssetID = sourceID
		rename := "must roll back"
		_, err = canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: selected.Canvas.Revision, Name: &rename, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}})
		if !errors.Is(err, canvas.ErrInvalid) {
			t.Fatal("unrelated asset accepted as an output", err)
		}
		restored, _ = canvases.Get(ctx, "image-operations-user", input.CanvasID)
		if restored.Canvas.Revision != selected.Canvas.Revision || restored.Canvas.Name == rename {
			t.Fatal("failed output selection partially committed")
		}
	})
	t.Run("opaque foreground is rejected without exposing partial outputs", func(t *testing.T) {
		input, _ := makeCanvas("cutout")
		var task generation.Task
		json.Unmarshal(request("POST", "/api/v1/image-tasks", input, token, 201).Body.Bytes(), &task)
		opaqueForeground.Store(true)
		defer opaqueForeground.Store(false)
		for range 3 {
			tick(task.ID)
		}
		done := get(task.ID)
		if done.Status != "failed" || done.ErrorCode != "invalid_image_outputs" || done.Result != nil || len(done.Outputs) != 0 {
			t.Fatal("opaque cutout was reported as a successful foreground", done.Status, done.ErrorCode)
		}
		var remaining int64
		db.ORM.Table("resource_reservations").Where("task_id=?", task.ID).Count(&remaining)
		if remaining != 0 {
			t.Fatal("rejected foreground retained quota reservation")
		}
	})
	t.Run("Nano Banana 3 ordered PNG layers and transparent cutout", func(t *testing.T) {
		row, err := modelService.SaveModel(ctx, "", models.ModelInput{
			ConnectionID: connection.ID, TemplateID: "apimart:gemini-nano-banana-3", Enabled: &yes,
		})
		mustProvider(t, err)
		publishScenarioModel(t, modelService, row.ID)
		rows, err := modelService.Public(ctx)
		mustProvider(t, err)
		var nano models.PublicModel
		for _, candidate := range rows {
			if candidate.ID == row.ID {
				nano = candidate
			}
		}
		if len(nano.ImageOperations) != 2 {
			t.Fatal("Nano operations not available in the public catalog")
		}
		for _, kind := range []string{"layers", "cutout"} {
			input, _ := makeCanvasWithModel(kind, nano)
			var task generation.Task
			payload := request("POST", "/api/v1/image-tasks", input, token, 201)
			mustProvider(t, json.Unmarshal(payload.Body.Bytes(), &task))
			for range 3 {
				tick(task.ID)
			}
			done := get(task.ID)
			if done.Status != "succeeded" || done.Result == nil || len(done.Outputs) != 2 ||
				done.Outputs[0].Role != "base" || done.Outputs[1].Role != "foreground" ||
				done.Outputs[1].ZIndex != 1 || len(done.Outputs[1].Bounds) != 0 ||
				done.Outputs[1].Asset.Width != done.Outputs[0].Asset.Width {
				t.Fatal("missing aligned output", kind, done.Status, done.ErrorCode)
			}
			if kind == "cutout" && done.Result.ID != done.Outputs[1].ID {
				t.Fatal("cutout selected the background")
			}
		}
		mismatchedCanvas.Store(true)
		defer mismatchedCanvas.Store(false)
		input, _ := makeCanvasWithModel("layers", nano)
		var task generation.Task
		mustProvider(t, json.Unmarshal(request("POST", "/api/v1/image-tasks", input, token, 201).Body.Bytes(), &task))
		for range 3 {
			tick(task.ID)
		}
		if done := get(task.ID); done.ErrorCode != "invalid_image_outputs" ||
			done.Result != nil || len(done.Outputs) != 0 {
			t.Fatal("incompatible layer dimensions must not be stretched to the base")
		}
	})
	t.Run("layer documents, owned references and frozen composition receipts", func(t *testing.T) {
		input, access := makeCanvas("layers")
		input.ImageOperation.Selections = [][]int{{10, 20, 250, 260}}
		draft, _ := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		var node canvas.Node
		for _, n := range draft.Nodes {
			if n.ID == input.NodeID {
				node = n
			}
		}
		node.Data.ImageOperation = input.ImageOperation
		saved, err := canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: draft.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}})
		if err != nil {
			t.Fatal(err)
		}
		input.CanvasRevision = saved.Canvas.Revision
		var task generation.Task
		json.Unmarshal(request("POST", "/api/v1/image-tasks", input, token, 201).Body.Bytes(), &task)
		for range 3 {
			tick(task.ID)
		}
		done := get(task.ID)
		if done.Status != "succeeded" || len(done.Outputs) != 3 || done.Result.ID != done.Outputs[0].Asset.ID {
			t.Fatal("layer task did not retain base and all foregrounds", done.Status)
		}
		doc := &canvas.LayerComposition{Version: 1, TaskID: task.ID, Width: 512, Height: 512}
		for i, o := range done.Outputs {
			doc.Layers = append(doc.Layers, canvas.ImageLayer{ID: o.ID, AssetID: o.Asset.ID, Name: fmt.Sprintf("layer %d", i), Width: 1, Height: 1, Visible: true, Opacity: 1})
		}
		node.Data.ImageRecipe = &imagetools.Recipe{ID: "layers"}
		node.Data.LayerComposition = doc
		node.Data.AssetID = done.Result.ID
		saved, err = canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}})
		if err != nil {
			t.Fatal(err)
		}
		restored, _ := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		for _, n := range restored.Nodes {
			if n.ID == node.ID && (len(n.LayerAssets) != 3 || n.Data.LayerComposition.Layers[1].AssetID != done.Outputs[1].Asset.ID) {
				t.Fatal("layer document or authorized metadata not restored")
			}
		}
		var refs int64
		db.ORM.Table("canvas_node_assets").Where("canvas_id=? AND node_id=?", input.CanvasID, node.ID).Count(&refs)
		if refs != 4 {
			t.Fatal("source and all layers were not indexed atomically", refs)
		}
		foreign := assets.Asset{ID: uid(), UserID: "image-operations-other", StorageBackend: "local", StorageKey: "foreign-layer.png", ContentType: "image/png", ByteSize: 1, Width: 128, Height: 128}
		if err := db.ORM.Create(&foreign).Error; err != nil {
			t.Fatal(err)
		}
		doc.Layers[1].AssetID = foreign.ID
		_, err = canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}})
		if !errors.Is(err, canvas.ErrInvalid) {
			t.Fatal("foreign account layer asset accepted", err)
		}
		doc.Layers[1].AssetID = done.Outputs[1].Asset.ID
		// A foreign layer identity must roll back the whole batch, including its canvas name.
		doc.Layers[1].ID = uid()
		name := "must not commit"
		_, err = canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: saved.Canvas.Revision, Name: &name, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}})
		if !errors.Is(err, canvas.ErrInvalid) {
			t.Fatal("unrelated layer identity accepted", err)
		}
		doc.Layers[1].ID = done.Outputs[1].ID
		restored, _ = canvases.Get(ctx, "image-operations-user", input.CanvasID)
		if restored.Canvas.Name == name || restored.Canvas.Revision != saved.Canvas.Revision {
			t.Fatal("layer batch partially committed")
		}
		up := assets.UploadInput{RequestID: uid(), CanvasID: input.CanvasID, CanvasRevision: saved.Canvas.Revision, SessionID: input.SessionID, LeaseGeneration: input.LeaseGeneration, NodeID: node.ID, SourceAssetID: node.Data.AssetID, Composition: doc}
		upload := func(value assets.UploadInput, who string, want int) assets.Asset {
			t.Helper()
			var body bytes.Buffer
			writer := multipart.NewWriter(&body)
			raw, _ := json.Marshal(value)
			_ = writer.WriteField("input", string(raw))
			part, _ := writer.CreateFormFile("file", "layers.png")
			_, _ = part.Write(imageBytes["/base.png"])
			_ = writer.Close()
			req := httptest.NewRequest("POST", "/api/v1/image-assets/composition", &body)
			req.Header.Set("Content-Type", writer.FormDataContentType())
			req.Header.Set("Origin", "http://127.0.0.1:3134")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: who})
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != want {
				t.Fatalf("composition upload got %d want %d %s", rec.Code, want, rec.Body.String())
			}
			var result assets.Asset
			json.Unmarshal(rec.Body.Bytes(), &result)
			return result
		}
		upload(up, otherToken, 404)
		stale := up
		stale.CanvasRevision--
		upload(stale, token, 409)
		stale = up
		stale.LeaseGeneration++
		upload(stale, token, 423)
		bad := *doc
		bad.Layers = append([]canvas.ImageLayer{}, doc.Layers...)
		bad.Layers[1].X = .25
		stale = up
		stale.Composition = &bad
		upload(stale, token, 409)
		merged := upload(up, token, 201)
		if merged.Width != 512 || merged.Height != 512 {
			t.Fatal("composition size lost")
		}
		doc.Layers[1].Rotation = 90
		doc.Layers[1].Opacity = .5
		changed, err := canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: saved.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}})
		if err != nil {
			t.Fatal(err)
		}
		// An unknown response may recover its exact frozen upload after later edits.
		doc.Layers[1].Rotation = 0
		doc.Layers[1].Opacity = 1
		if retry := upload(up, token, 201); retry.ID != merged.ID {
			t.Fatal("composition receipt created another asset")
		}
		up.RequestID = uid()
		upload(up, token, 409)
		_ = changed
	})
	t.Run("opaque redraw input never creates a paid POST", func(t *testing.T) {
		input, _ := makeCanvas("layer-redraw")
		var task generation.Task
		json.Unmarshal(request("POST", "/api/v1/image-tasks", input, token, 201).Body.Bytes(), &task)
		before := submits.Load()
		for range 3 {
			tick(task.ID)
		}
		if get(task.ID).Status != "failed" || submits.Load() != before {
			t.Fatal("opaque input reached the transparent paid generation")
		}
	})
	t.Run("transparent layer redraw uses its alpha protocol", func(t *testing.T) {
		input, access := makeCanvas("layer-redraw")
		// Attach an existing owned transparent foreground as the actual source.
		var asset generation.Asset
		if err := db.ORM.Where("user_id=? AND width=128 AND content_type='image/png'", "image-operations-user").First(&asset).Error; err != nil {
			t.Fatal(err)
		}
		draft, _ := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		updates := []canvas.NodeUpdate{}
		for _, node := range draft.Nodes {
			if node.ID == input.NodeID {
				node.Data.ImageOperation.SourceAssetID = asset.ID
			} else {
				node.Data.AssetID = asset.ID
			}
			updates = append(updates, canvas.NodeUpdate{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}})
		}
		saved, err := canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: draft.Canvas.Revision, Nodes: canvas.NodeBatch{Update: updates}})
		if err != nil {
			t.Fatal(err)
		}
		input.CanvasRevision = saved.Canvas.Revision
		input.ImageOperation.SourceAssetID = asset.ID
		input.InputAssetIDs = []string{asset.ID}
		var task generation.Task
		json.Unmarshal(request("POST", "/api/v1/image-tasks", input, token, 201).Body.Bytes(), &task)
		for range 3 {
			tick(task.ID)
		}
		done := get(task.ID)
		if done.Status != "succeeded" || done.Result.ContentType != "image/png" {
			t.Fatal("transparent redraw failed", done.Status, done.ErrorCode)
		}
	})
	t.Run("expanded variants share a frozen frame and resume the accepted batch", func(t *testing.T) {
		input, access := makeCanvas("expand")
		doc, err := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		if err != nil {
			t.Fatal(err)
		}
		var result canvas.Node
		for _, node := range doc.Nodes {
			if node.ID == input.NodeID {
				result = node
			}
		}
		result.ID = uid()
		edge := doc.Edges[0]
		edge.ID = uid()
		edge.Target = result.ID
		saved, err := canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{
			Access: access, RequestID: uid(), BaseRevision: doc.Canvas.Revision,
			Nodes: canvas.NodeBatch{Create: []canvas.Node{result}},
			Edges: canvas.EdgeBatch{Create: []canvas.Edge{edge}},
		})
		if err != nil {
			t.Fatal(err)
		}
		input.CanvasRevision = saved.Canvas.Revision
		other := input
		other.NodeID = result.ID
		batch := generation.CanvasImageBatchInput{RequestID: uid(), Items: []generation.Input{input, other}}
		const path = "/api/v1/image-task-batches"
		fetch := func() []generation.Task {
			t.Helper()
			var v struct {
				Tasks []generation.Task `json:"tasks"`
			}
			response := request("POST", path, batch, token, 201)
			if err := json.Unmarshal(response.Body.Bytes(), &v); err != nil || len(v.Tasks) != 2 {
				t.Fatal("expand batch", err)
			}
			return v.Tasks
		}
		first, again := fetch(), fetch()
		if first[0].ID != again[0].ID || first[1].ID != again[1].ID || first[0].ID == first[1].ID {
			t.Fatal("expand retry changed task IDs")
		}
		frame := *other.ImageOperation.Frame
		frame.Width++
		op := *other.ImageOperation
		op.Frame = &frame
		batch.Items[1].ImageOperation = &op
		request("POST", path, batch, token, 400)
	})
	t.Run("expansion preserves exact source pixels and frozen geometry", func(t *testing.T) {
		input, access := makeCanvas("expand")
		var task generation.Task
		json.Unmarshal(request("POST", "/api/v1/image-tasks", input, token, 201).Body.Bytes(), &task)
		draft, err := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		if err != nil {
			t.Fatal(err)
		}
		for _, node := range draft.Nodes {
			if node.ID == input.NodeID {
				node.Data.Prompt = "新的草稿"
				node.Data.ImageOperation.Frame.X = 100
				if _, err := canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: draft.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &node.Data}}}}}); err != nil {
					t.Fatal(err)
				}
			}
		}
		for range 3 {
			tick(task.ID)
		}
		done := get(task.ID)
		if done.ImageOperation == nil || done.ImageOperation.Frame.X != 80 {
			t.Fatal("accepted frame was not frozen")
		}
		after, err := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		if err != nil {
			t.Fatal(err)
		}
		for _, node := range after.Nodes {
			if node.ID == input.NodeID && (node.Data.Prompt != "新的草稿" || node.Data.ImageOperation.Frame.X != 100) {
				t.Fatal("worker overwrote newer node input")
			}
		}
		if done.Status != "succeeded" || len(done.Outputs) != 1 || done.Result.Width != 1200 || done.Result.Height != 720 {
			t.Fatal("expansion frame was ignored", done.Status)
		}
		asset, err := service.Asset(ctx, "image-operations-user", done.Result.ID)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := store.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
		if err != nil {
			t.Fatal(err)
		}
		img, _, err := image.Decode(bytes.NewReader(raw))
		if err != nil {
			t.Fatal(err)
		}
		for y := 0; y < 540; y++ {
			for x := 0; x < 960; x++ {
				if color.NRGBAModel.Convert(img.At(x+80, y+90)) != color.NRGBAModel.Convert(sourceImage.At(x, y)) {
					t.Fatal("original source pixel changed")
				}
			}
		}
		if color.NRGBAModel.Convert(img.At(0, 0)) != color.NRGBAModel.Convert(base.At(0, 0)) {
			t.Fatal("generated margin missing")
		}
	})
	t.Run("unknown paid POST is not resubmitted", func(t *testing.T) {
		input, _ := makeCanvas("expand")
		var task generation.Task
		json.Unmarshal(request("POST", "/api/v1/image-tasks", input, token, 201).Body.Bytes(), &task)
		before := submits.Load()
		ambiguous.Store(true)
		tick(task.ID)
		ambiguous.Store(false)
		tick(task.ID)
		if get(task.ID).Status != "uncertain" || submits.Load() != before+1 {
			t.Fatal("unknown POST was automatically repeated")
		}
	})

	if addr := os.Getenv("IMAGE_OPERATIONS_UI"); addr != "" {
		// The real canvas reads the vision catalog and the image style library on demand.
		agents, err := agent.New(db, modelService, "", "", "")
		if err != nil {
			t.Fatal(err)
		}
		agentapi.Register(router, accounts, agents)
		if addr != "127.0.0.1:18195" {
			t.Fatal("loopback fixture only")
		}
		input, _ := makeCanvas("cutout")
		// Remove the prepared result; the browser creates tool results through production commands.
		document, _ := canvases.Get(ctx, "image-operations-user", input.CanvasID)
		access := canvas.Access{SessionID: input.SessionID, Generation: input.LeaseGeneration}
		if _, err := canvases.Save(ctx, "image-operations-user", input.CanvasID, canvas.Batch{Access: access, RequestID: uid(), BaseRevision: document.Canvas.Revision, Nodes: canvas.NodeBatch{Delete: []string{input.NodeID}}}); err != nil {
			t.Fatal(err)
		}
		if err := canvases.Release(ctx, "image-operations-user", input.CanvasID, access); err != nil {
			t.Fatal(err)
		}
		if err := queue.Start(context.Background()); err != nil {
			t.Fatal(err)
		}
		defer queue.StopAndCancel(context.Background())
		listener, err := net.Listen("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("IMAGE_OPERATIONS_UI_READY", input.CanvasID)
		deadline := time.Now().Add(20 * time.Minute)
		for time.Now().Before(deadline) {
			if _, err := os.Stat(os.Getenv("IMAGE_OPERATIONS_UI_STOP")); err == nil {
				break
			}
			time.Sleep(time.Second)
		}
	}
}

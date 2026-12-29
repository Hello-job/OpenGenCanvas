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

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	gatewayapi "opengencanvas.local/server/internal/httpapi/gateway"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

type imageTransport func(*http.Request) (*http.Response, error)

func (f imageTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type imageLog struct {
	mu     sync.Mutex
	buffer bytes.Buffer
}

func (l *imageLog) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buffer.Write(p)
}

func (l *imageLog) String() string { l.mu.Lock(); defer l.mu.Unlock(); return l.buffer.String() }
func imagePtr[T any](value T) *T   { return &value }
func TestImageGenerationIntegration(t *testing.T) {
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
		if e = db.ORM.Create(&auth.User{ID: "images-test-" + role, Email: "images-" + role + "@example.test", Role: actual, PasswordHash: hash}).Error; e != nil {
			t.Fatal(e)
		}
	}
	// The fixture owns an isolated database. The runner removes it as a unit
	// because immutable price revisions retain references to the model.
	publicURL := "http://127.0.0.1:3132"
	if raw := os.Getenv("IMAGE_TEST_PUBLIC_URL"); raw != "" {
		if raw != "http://127.0.0.1:3133" {
			t.Fatal("loopback fixture only")
		}
		publicURL = raw
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	_, admin, _ := accounts.Login(ctx, "images-admin@example.test", password)
	_, user, _ := accounts.Login(ctx, "images-user@example.test", password)
	_, other, _ := accounts.Login(ctx, "images-other@example.test", password)
	modelService, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)))
	pricing := &credits.Service{DB: db.ORM, Models: modelService}
	listModel := func(id string) { t.Helper(); listFixture(t, pricing, "images-test-admin", id, 0) }
	var imageBytes bytes.Buffer
	pic := image.NewRGBA(image.Rect(0, 0, 640, 360))
	for y := 0; y < 360; y++ {
		for x := 0; x < 640; x++ {
			pic.Set(x, y, color.RGBA{uint8(x * 255 / 640), uint8(y * 255 / 360), 120, 255})
		}
	}
	_ = png.Encode(&imageBytes, pic)
	var submits, polls, tests atomic.Int32
	var failAuth atomic.Bool
	upstream := &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(r *http.Request) (*http.Response, error) {
		status, body := 200, ""
		if r.URL.Host == "media.example.com" {
			if r.Header.Get("Authorization") != "" || r.Header.Get("X-Private") != "" {
				t.Error("credentials leaked to CDN")
			}
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(imageBytes.Bytes()))}, nil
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
	r := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	registerModelRoutes(r, accounts, modelService)
	gatewayapi.Register(r, accounts, modelService.Directory, upstream)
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
	json.Unmarshal(request("POST", "/api/v1/admin/connections", models.ConnectionInput{Name: "Images fixture", Provider: "apimart", APIKey: "image-private-key", BaseURL: "https://api.apimart.ai/v1", Enabled: imagePtr(true), Headers: imagePtr([]models.HeaderInput{{Name: "X-Private", Value: "header-secret"}})}, admin, true, 200).Body.Bytes(), &connection)
	var model models.Published
	json.Unmarshal(request("POST", "/api/v1/admin/models", models.ModelInput{ConnectionID: connection.ID, TemplateID: "apimart:seedream-4.5", Enabled: imagePtr(true)}, admin, true, 200).Body.Bytes(), &model)
	testPath := "/api/v1/admin/connections/" + connection.ID + "/test"
	request("POST", testPath, map[string]any{"version": connection.Version}, user, true, 403)
	request("POST", testPath, map[string]any{"version": connection.Version}, admin, false, 403)
	result := request("POST", testPath, map[string]any{"version": connection.Version}, admin, true, 200)
	if !strings.Contains(result.Body.String(), `"ok":true`) || submits.Load() != 0 || tests.Load() != 1 {
		t.Fatal("connection test generated or failed")
	}
	failAuth.Store(true)
	result = request("POST", testPath, map[string]any{"version": connection.Version}, admin, true, 200)
	if !strings.Contains(result.Body.String(), `"ok":false`) || strings.Contains(result.Body.String(), "secret") {
		t.Fatal("unsafe failed test")
	}
	failAuth.Store(false)
	request("POST", testPath, map[string]any{"version": 0}, admin, true, 409)

	listModel(model.ID)

	// Optional local browser fixture: genuine accounts, API, PostgreSQL, River and disk; only the upstream HTTP transport is replaced.
	if addr := os.Getenv("IMAGE_TEST_UI"); addr != "" {
		images.Canvases = canvas.New(db.ORM)
		if addr != "127.0.0.1:18189" && addr != "127.0.0.1:18190" {
			t.Fatal("loopback fixture only")
		}
		// Browser fixture covers the real video path with a local MP4 and simulated provider only.
		videoData, err := os.ReadFile("../../storage/testdata/sample.mp4")
		if err != nil {
			t.Fatal(err)
		}
		for _, template := range []string{"apimart:seedance-1.5-pro", "apimart:imagen-4.0-apimart"} {
			row, err := modelService.SaveModel(ctx, "", models.ModelInput{
				ConnectionID: connection.ID, TemplateID: template, Enabled: imagePtr(true),
			})
			mustProvider(t, err)
			listModel(row.ID)
		}
		originalTransport := upstream.HTTP.Transport
		var videoSubmissions atomic.Int32
		upstream.HTTP.Transport = imageTransport(func(req *http.Request) (*http.Response, error) {
			body := ""
			switch req.URL.Path {
			case "/v1/videos/generations":
				body = fmt.Sprintf(
					`{"code":200,"data":[{"task_id":"fixture_video_%d","status":"submitted"}]}`,
					videoSubmissions.Add(1),
				)
			case "/fixture-video.mp4":
				return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(videoData))}, nil
			default:
				id, ok := strings.CutPrefix(req.URL.Path, "/v1/tasks/fixture_video_")
				if !ok {
					return originalTransport.RoundTrip(req)
				}
				body = fmt.Sprintf(
					`{"code":200,"data":{"id":"fixture_video_%s","status":"completed",`+
						`"result":{"videos":[{"url":["https://media.example.com/fixture-video.mp4"]}]}}}`,
					id,
				)
			}
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
		})
		if e = queue.Start(context.Background()); e != nil {
			t.Fatal(e)
		}
		defer queue.StopAndCancel(context.Background())
		server := &http.Server{Addr: addr, Handler: r, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.ListenAndServe()
		t.Log("IMAGE_UI_READY")
		timer := time.NewTimer(30 * time.Minute)
		defer timer.Stop()
		<-timer.C
		return
	}

	input := generation.Input{RequestID: "11111111-1111-4111-8111-111111111111", NodeID: "22222222-2222-4222-8222-222222222222", ModelID: model.ID, TemplateRevision: "apimart-2026-10-22", Prompt: "gradient landscape", Parameters: map[string]any{"resolution": "2K", "ratio": "16:9"}, InputAssetIDs: []string{}}
	request("POST", "/api/v1/image-tasks", input, "", true, 401)
	request("POST", "/api/v1/image-tasks", input, user, false, 403)
	var task generation.Task
	raw := request("POST", "/api/v1/image-tasks", input, user, true, 201).Body.Bytes()
	json.Unmarshal(raw, &task)
	original := task.ID
	if task.Status != "queued" || original == "" {
		t.Fatal("task not queued")
	}
	json.Unmarshal(request("POST", "/api/v1/image-tasks", input, user, true, 201).Body.Bytes(), &task)
	if task.ID != original {
		t.Fatal("request not idempotent")
	}
	var count int64
	db.ORM.Table("river_job").Where("kind = ?", "opengencanvas.image.v1").Count(&count)
	if count != 1 {
		t.Fatal("duplicate job")
	}
	input.Prompt = "different"
	request("POST", "/api/v1/image-tasks", input, user, true, 409)
	input.Prompt = "gradient landscape"
	request("GET", "/api/v1/image-tasks/"+task.ID, nil, other, false, 404)
	invalid := input
	invalid.RequestID = "33333333-3333-4333-8333-333333333333"
	invalid.Parameters = map[string]any{"resolution": "8K", "ratio": "16:9"}
	request("POST", "/api/v1/image-tasks", invalid, user, true, 400)
	invalid.Parameters = input.Parameters
	invalid.TemplateRevision = "old"
	request("POST", "/api/v1/image-tasks", invalid, user, true, 409)
	// A failed River insert must roll back the business task in the same SQL transaction.
	if e = db.ORM.Exec(`CREATE FUNCTION reject_image_job()
 RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF NEW.kind='opengencanvas.image.v1' THEN RAISE EXCEPTION 'fixture insert rejected'; END IF;
 RETURN NEW;
 END $$;
 CREATE TRIGGER reject_image_job BEFORE INSERT ON river_job
 FOR EACH ROW EXECUTE FUNCTION reject_image_job()`).Error; e != nil {
		t.Fatal(e)
	}
	invalid.TemplateRevision = input.TemplateRevision
	request("POST", "/api/v1/image-tasks", invalid, user, true, 500)
	db.ORM.Model(&generation.Task{}).Where("request_id = ?", invalid.RequestID).Count(&count)
	if count != 0 {
		t.Fatal("orphan task committed")
	}
	db.ORM.Exec("DROP TRIGGER reject_image_job ON river_job; DROP FUNCTION reject_image_job()")
	// Rotate the connection after accepting the task. Existing work must use its encrypted snapshot.
	_, e = modelService.SaveConnection(ctx, connection.ID, models.ConnectionInput{Name: connection.Name, Provider: connection.Provider, BaseURL: connection.BaseURL, APIKey: "rotated-key", Enabled: imagePtr(false), Version: connection.Version})
	if e != nil {
		t.Fatal(e)
	}
	if e = queue.Start(ctx); e != nil {
		t.Fatal(e)
	}
	defer queue.StopAndCancel(context.Background())
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		task, e = images.Get(ctx, "images-test-user", original)
		if e != nil {
			t.Fatal(e)
		}
		if task.Status == "succeeded" {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if task.Status != "succeeded" || task.Result == nil || submits.Load() != 1 || polls.Load() < 1 {
		t.Fatalf("flow did not complete: %s %s", task.Status, task.ErrorCode)
	}
	raw = request("GET", "/api/v1/image-tasks/"+task.ID, nil, user, false, 200).Body.Bytes()
	for _, secret := range []string{"image-private-key", "header-secret", "private-url", "encryptedRuntime", "upstreamTaskId", "baseUrl"} {
		if bytes.Contains(raw, []byte(secret)) {
			t.Fatal("private task data exposed")
		}
	}
	request("GET", task.Result.URL, nil, "", false, 401)
	request("GET", task.Result.URL, nil, other, false, 404)
	media := request("GET", task.Result.URL, nil, user, false, 200)
	if !bytes.Equal(media.Body.Bytes(), imageBytes.Bytes()) || media.Header().Get("Content-Type") != "image/png" {
		t.Fatal("image not archived/served")
	}
	media = request("GET", task.Result.URL+"?download=1", nil, user, false, 200)
	if !strings.Contains(media.Header().Get("Content-Disposition"), "attachment") {
		t.Fatal("download not available")
	}
	// Owner references only. Re-enabling never submits a job itself.
	var latest models.Connection
	db.ORM.First(&latest, "id = ?", connection.ID)
	_, e = modelService.SaveConnection(ctx, connection.ID, models.ConnectionInput{Name: latest.Name, Provider: latest.Provider, BaseURL: latest.BaseURL, APIKey: "image-private-key", Enabled: imagePtr(true), Version: latest.Version})
	if e != nil {
		t.Fatal(e)
	}
	invalid.InputAssetIDs = []string{task.Result.ID}
	invalid.Prompt = "ambiguous"
	request("POST", "/api/v1/image-tasks", invalid, other, true, 400)
	var ambiguous generation.Task
	json.Unmarshal(request("POST", "/api/v1/image-tasks", invalid, user, true, 201).Body.Bytes(), &ambiguous)
	deadline = time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		ambiguous, _ = images.Get(ctx, "images-test-user", ambiguous.ID)
		if ambiguous.Status == "uncertain" {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if ambiguous.Status != "uncertain" {
		t.Fatal("ambiguous submit was not preserved")
	}
	before := submits.Load()
	w := &generation.Worker{Service: images}
	_ = w.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: ambiguous.ID}})
	if submits.Load() != before {
		t.Fatal("ambiguous task submitted twice")
	}
	// A process interrupted after marking submitting also must never re-POST.
	if e = db.ORM.Model(&generation.Task{}).Where("id = ?", ambiguous.ID).Updates(map[string]any{"status": "submitting", "error_code": ""}).Error; e != nil {
		t.Fatal(e)
	}
	_ = w.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: ambiguous.ID}})
	if submits.Load() != before {
		t.Fatal("crash recovery repeated billable POST")
	}

	if e = queue.StopAndCancel(context.Background()); e != nil {
		t.Fatal(e)
	}
	// Completed output can be archived again after a crash without a second paid submission.
	db.ORM.Model(&generation.Task{}).Where("id = ?", original).Update("status", "saving")
	if e = w.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: original}}); e != nil {
		t.Fatal(e)
	}
	if submits.Load() != before {
		t.Fatal("archival retry submitted again")
	}
	// A successful test of an obsolete configuration cannot mark its replacement green.
	db.ORM.First(&latest, "id = ?", connection.ID)
	_, e = modelService.TestConnection(ctx, connection.ID, latest.Version, func(checkCtx context.Context, _ models.RuntimeConnection) error {
		_, err := modelService.SaveConnection(checkCtx, latest.ID, models.ConnectionInput{Name: latest.Name, Provider: latest.Provider, BaseURL: latest.BaseURL, Enabled: imagePtr(true), Version: latest.Version, ConcurrencyLimit: imagePtr(1)})
		return err
	})
	if !errors.Is(e, models.ErrConflict) {
		t.Fatal("stale connection test accepted", e)
	}
	rows, _ := modelService.Connections(ctx)
	if rows[0].LastTestOK || rows[0].LastTestedAt != nil {
		t.Fatal("stale test persisted")
	}
	// Connection concurrency is checked before the billable request, including snoozed work.
	firstInput := input
	firstInput.RequestID = "44444444-4444-4444-8444-444444444444"
	first, e := images.Create(ctx, "images-test-user", firstInput)
	if e != nil {
		t.Fatal(e)
	}
	secondInput := firstInput
	secondInput.RequestID = "55555555-5555-4555-8555-555555555555"
	second, e := images.Create(ctx, "images-test-user", secondInput)
	if e != nil {
		t.Fatal(e)
	}
	_ = w.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: first.ID}})
	claimedCount := submits.Load()
	_ = w.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: second.ID}})
	second, _ = images.Get(ctx, "images-test-user", second.ID)
	if second.Status != "queued" || submits.Load() != claimedCount {
		t.Fatal("connection concurrency bypassed")
	}
	db.ORM.Model(&generation.Task{}).Where("id IN ?", []string{first.ID, second.ID}).Update("status", "failed")
	exerciseCanvasPersistence(t, ctx, db, r, images, user, other, model, task)
	exerciseCanvasGroups(t, ctx, db, r, user, other, task.Result.ID)
	t.Run("independent mixed channels and synchronous image protocol", func(t *testing.T) {
		var sends atomic.Int32
		// Simulate a gateway that returns alpha regardless of the requested background.
		var alpha bytes.Buffer
		sample := image.NewNRGBA(image.Rect(0, 0, 640, 360))
		sample.SetNRGBA(1, 0, color.NRGBA{R: 255, A: 255})
		if err := png.Encode(&alpha, sample); err != nil {
			t.Fatal(err)
		}
		gateway := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authHeader := r.Header.Get("Authorization")
			if authHeader != "Bearer channel-A" && authHeader != "Bearer channel-B" &&
				authHeader != "Bearer channel-C" {
				t.Error("wrong frozen channel credential")
				w.WriteHeader(401)
				return
			}
			switch r.URL.Path {
			case "/v1/models":
				fmt.Fprint(w, `{"object":"list","data":[{"id":"own-image"}]}`)
			case "/v1/tasks/image/quote":
				fmt.Fprint(w, `{"estimated_quota":17,"quota_per_unit":500000}`)
			case "/v1/chat/completions":
				var body struct{ Model string }
				if r.Method != "POST" || json.NewDecoder(r.Body).Decode(&body) != nil || body.Model != "own-image" {
					t.Error("wrong protocol request")
					w.WriteHeader(400)
					return
				}
				sends.Add(1)
				w.Header().Set("X-Oneapi-Request-Id", "same-id")
				fmt.Fprintf(w,
					`{"choices":[{"message":{"images":[{"image_url":{"url":"data:image/png;base64,%s"}}]}}]}`,
					base64.StdEncoding.EncodeToString(imageBytes.Bytes()))
			case "/v1/images/edits":
				if authHeader != "Bearer channel-C" || r.Method != "POST" || r.ParseMultipartForm(1<<20) != nil ||
					r.FormValue(
						"model",
					) != "gpt-image-2.6-flare" || r.FormValue("prompt") != "reuse mascot" ||
					r.FormValue("size") != "2448x3264" ||
					r.FormValue(
						"background",
					) != "transparent" || r.FormValue("output_format") != "png" ||
					r.FormValue("quality") != "xhigh" || r.FormValue("n") != "1" ||
					len(r.MultipartForm.File["image[]"]) != 1 {
					t.Error("invalid Flare edit request")
					w.WriteHeader(400)
					return
				}
				file, header, err := r.FormFile("image[]")
				if err != nil {
					t.Error(err)
					w.WriteHeader(400)
					return
				}
				defer file.Close()
				pixels, err := io.ReadAll(file)
				if err != nil || header.Header.Get("Content-Type") != "image/png" ||
					!bytes.Equal(pixels, imageBytes.Bytes()) {
					t.Error("reference pixels changed")
					w.WriteHeader(400)
					return
				}
				sends.Add(1)
				w.Header().Set("X-Oneapi-Request-Id", "edit-id")
				fmt.Fprintf(w, `{"data":[{"b64_json":"%s"}]}`, base64.StdEncoding.EncodeToString(alpha.Bytes()))
			case "/v1/images/generations":
				var body struct {
					Model, Prompt, Size, Quality, Background string
					Format                                   string `json:"output_format"`
					N                                        int
				}
				if authHeader != "Bearer channel-C" || r.Method != "POST" ||
					json.NewDecoder(r.Body).Decode(&body) != nil ||
					body.Model != "gpt-image-2.6-flare" ||
					body.Background != "opaque" || body.Format != "png" ||
					body.Size != "2448x3264" || body.Quality != "xhigh" ||
					body.N != 1 {
					t.Error("invalid OpenAI Images request")
					w.WriteHeader(400)
					return
				}
				sends.Add(1)
				switch body.Prompt {
				case "bad-format":
					fmt.Fprint(w, `{"data":[]}`)
					return
				case "gateway-timeout":
					w.WriteHeader(http.StatusGatewayTimeout)
					return
				case "gateway-throttle":
					w.WriteHeader(http.StatusTooManyRequests)
					return
				case "color":
				default:
					t.Error("unexpected OpenAI Images prompt")
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				w.Header().Set("X-Oneapi-Request-Id", "same-id")
				fmt.Fprintf(w, `{"data":[{"b64_json":"%s"}]}`, base64.StdEncoding.EncodeToString(alpha.Bytes()))
			case "/api/log/token":
				if authHeader == "Bearer channel-A" {
					t.Error("unexpected receipt lookup")
				}
				quota := 12
				sku := "own-image"
				if authHeader == "Bearer channel-C" {
					quota = 34
					sku = "gpt-image-2.6-flare"
				}
				fmt.Fprintf(
					w,
					`{"success":true,"data":[{"request_id":"same-id","type":2,"model_name":%q,"quota":%d},`+
						`{"request_id":"edit-id","type":2,"model_name":"gpt-image-2.6-flare","quota":39}]}`,
					sku,
					quota,
				)
			default:
				t.Error("unexpected request path", r.URL.Path)
				w.WriteHeader(404)
			}
		}))
		defer gateway.Close()
		trusted, err := newapi.Deployment(gateway.URL)
		if err != nil {
			t.Fatal(err)
		}
		modelService.Deployment = trusted
		images.Gateway = trusted
		for index, suffix := range []string{"A", "B", "C"} {
			connInput := models.ConnectionInput{Name: "Images fixture", Provider: "openai-compatible",
				BaseURL: trusted.ChatBaseURL(),
				APIKey:  "channel-" + suffix, Enabled: imagePtr(true), NewAPIReceipts: imagePtr(index > 0)}
			var c models.Connection
			decodeBillingResponse(t, request("POST", "/api/v1/admin/connections", connInput, admin, true, 200), &c)
			if c.ID == models.GatewayConnectionID || c.NewAPIReceipts != (index > 0) {
				t.Fatal("channel identity lost")
			}
			endpoint := "/api/v1/admin/connections/" + c.ID
			quote := endpoint + "/tasks/image/estimate"
			body := map[string]string{"model": "own-image"}
			request("POST", quote, body, user, true, 403)
			var estimate newapi.TaskEstimate
			decodeBillingResponse(t, request("POST", quote, body, admin, true, 200), &estimate)
			if estimate.Quota != 17 {
				t.Fatal("missing channel estimate")
			}
			var check models.TestResult
			version := map[string]int64{"version": c.Version}
			decodeBillingResponse(t, request("POST", endpoint+"/test", version, admin, true, 200), &check)
			if !check.OK {
				t.Fatal("read-only connection test failed", check.Code)
			}
			chat := models.ModelInput{ConnectionID: c.ID, TemplateID: models.ChatTemplateID,
				UpstreamModel: imagePtr("own-chat"), Enabled: imagePtr(false)}
			image := models.ModelInput{ConnectionID: c.ID, TemplateID: "custom:image", Enabled: imagePtr(false),
				CustomMedia: &models.CustomMedia{Protocol: "chat-image", UpstreamModel: "own-image",
					Source: "fixture", PromptLimit: 10000, Parameters: []models.CustomMediaParameter{}}}
			if suffix == "C" {
				image.TemplateID = "openai-compatible:gpt-image-2.6-flare"
				image.CustomMedia = nil
			}
			batch := map[string]any{"version": c.Version, "models": []models.ModelInput{chat, chat}}
			request("POST", endpoint+"/import", batch, user, true, 403)
			request("POST", endpoint+"/import", batch, admin, true, 409)
			batch["models"] = []models.ModelInput{chat, image}
			var imported struct{ Models []models.Published }
			decodeBillingResponse(t, request("POST", endpoint+"/import", batch, admin, true, 200), &imported)
			if len(imported.Models) != 2 || imported.Models[1].Enabled || int(sends.Load()) != index {
				t.Fatal("partial import or unexpected dispatch")
			}
			draft := imported.Models[1]
			image.Version, image.TemplateID, image.Enabled = draft.Version, draft.TemplateID, imagePtr(true)
			var enabled models.Published
			updated := request("PUT", "/api/v1/admin/models/"+draft.ID, image, admin, true, 200)
			decodeBillingResponse(t, updated, &enabled)
			listModel(enabled.ID)
			var catalog struct{ Models []models.PublicModel }
			decodeBillingResponse(t, request("GET", "/api/v1/models", nil, user, false, 200), &catalog)
			revision := ""
			for _, item := range catalog.Models {
				if item.ID == enabled.ID && item.Kind == "image" {
					if item.Fields == nil {
						t.Fatal("parameterless image model must expose an empty field list")
					}
					revision = item.Revision
				}
			}
			if revision == "" {
				t.Fatal("listed binding missing from image catalog")
			}
			payload := generation.Input{RequestID: fmt.Sprintf("88111111-1111-4111-8111-%012d", index),
				NodeID:  input.NodeID,
				ModelID: enabled.ID, TemplateRevision: revision,
				Prompt: "color", Parameters: map[string]any{}}
			if suffix == "C" {
				payload.Parameters = map[string]any{"size": "123x123", "quality": "xhigh", "background": "opaque"}
				request("POST", "/api/v1/image-tasks", payload, user, true, 400)
				payload.Parameters["size"] = "2448x3264"
				payload.Parameters["background"] = "invalid"
				request("POST", "/api/v1/image-tasks", payload, user, true, 400)
				payload.Parameters["background"] = "opaque"
			}
			var accepted generation.Task
			decodeBillingResponse(t, request("POST", "/api/v1/image-tasks", payload, user, true, 201), &accepted)
			job := &river.Job[generation.Args]{Args: generation.Args{TaskID: accepted.ID}}
			for range 3 {
				_ = w.Work(ctx, job)
			}
			var completed generation.Task
			read := request("GET", "/api/v1/image-tasks/"+accepted.ID, nil, user, false, 200)
			decodeBillingResponse(t, read, &completed)
			if completed.Status != "succeeded" || completed.Result == nil || int(sends.Load()) != index+1 {
				t.Fatal("synchronous image delivery failed", completed.Status, completed.ErrorCode)
			}
			var amount string
			err := db.ORM.Table("credit_execution_charges").Select("coalesce(supplier_bill->>'credits','')").
				Where("business_id=?", "media:"+accepted.ID).Row().Scan(&amount)
			if err != nil || amount != []string{"", "12", "34"}[index] {
				t.Fatal("receipt crossed channel boundary", err, amount)
			}
			if suffix == "C" {
				raw := request("GET", completed.Result.URL, nil, user, false, 200)
				actual, err := png.Decode(raw.Body)
				if err != nil {
					t.Fatal(err)
				}
				if color.NRGBAModel.Convert(actual.At(0, 0)) != (color.NRGBA{255, 255, 255, 255}) ||
					color.NRGBAModel.Convert(actual.At(1, 0)) != (color.NRGBA{255, 0, 0, 255}) {
					t.Fatal("opaque output must preserve the subject and cover transparent pixels")
				}
				for i, failure := range []struct{ prompt, status, code string }{
					{"bad-format", "uncertain", "upstream_invalid_response"},
					{"gateway-timeout", "uncertain", "upstream_request_timeout"},
					{"gateway-throttle", "failed", "upstream_rate_limited"},
				} {
					payload.RequestID = fmt.Sprintf("88111111-1111-4111-8111-%012d", 10+i)
					payload.Prompt = failure.prompt
					accept := request("POST", "/api/v1/image-tasks", payload, user, true, 201)
					decodeBillingResponse(t, accept, &accepted)
					job.Args.TaskID = accepted.ID
					_ = w.Work(ctx, job)
					_ = w.Work(ctx, job)
					read := request("GET", "/api/v1/image-tasks/"+accepted.ID, nil, user, false, 200)
					decodeBillingResponse(t, read, &completed)
					if completed.Status != failure.status || completed.ErrorCode != failure.code ||
						int(sends.Load()) != 4+i {
						t.Fatal("wrong image failure or repeated dispatch",
							completed.Status, completed.ErrorCode, sends.Load(),
						)
					}
				}
				// Send a previous output through the public endpoint and let River dispatch the edit.
				payload.RequestID = "88111111-1111-4111-8111-000000000020"
				payload.Prompt = "reuse mascot"
				payload.Parameters["background"] = "transparent"
				payload.InputAssetIDs = []string{task.Result.ID}
				request("POST", "/api/v1/image-tasks", payload, other, true, 400)
				decodeBillingResponse(t, request("POST", "/api/v1/image-tasks", payload, user, true, 201), &accepted)
				edits, err := jobs.New(db, logger, images.Register)
				if err != nil {
					t.Fatal(err)
				}
				if err = edits.Start(ctx); err != nil {
					t.Fatal(err)
				}
				defer edits.StopAndCancel(context.Background())
				for end := time.Now().Add(12 * time.Second); time.Now().Before(end); {
					completed, err = images.Get(ctx, "images-test-user", accepted.ID)
					if err != nil {
						t.Fatal(err)
					}
					if completed.Status == "succeeded" || completed.Status == "failed" ||
						completed.Status == "uncertain" {
						break
					}
					time.Sleep(100 * time.Millisecond)
				}
				if completed.Status != "succeeded" || completed.Result == nil || sends.Load() != 7 {
					t.Fatal("Flare reference delivery", completed.Status, completed.ErrorCode, sends.Load())
				}
				if !bytes.Equal(
					request("GET", completed.Result.URL, nil, user, false, 200).Body.Bytes(),
					alpha.Bytes(),
				) {
					t.Fatal("transparent output changed")
				}
				err = db.ORM.Table("credit_execution_charges").
					Select("coalesce(supplier_bill->>'credits','')").
					Where("business_id=?", "media:"+accepted.ID).
					Row().Scan(&amount)
				if err != nil || amount != "39" {
					t.Fatal("edit receipt", amount, err)
				}
			}
		}
	})
	// Account limits are authoritative even if another tab submits directly.
	for n := 0; n < 20; n++ {
		copy := task
		copy.ID = fmt.Sprintf("77777777-7777-4777-8777-%012d", n)
		copy.RequestID = copy.ID
		copy.Status = "queued"
		copy.Result = nil
		if e = db.ORM.Create(&copy).Error; e != nil {
			t.Fatal(e)
		}
	}
	secondInput.RequestID = "66666666-6666-4666-8666-666666666666"
	request("POST", "/api/v1/image-tasks", secondInput, user, true, 429)
	if strings.Contains(logs.String(), "image-private-key") || strings.Contains(logs.String(), "private-url") || strings.Contains(logs.String(), "secret-network-detail") {
		t.Fatal("secret logged")
	}
}

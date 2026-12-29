package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/apimart"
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

func TestMetasoH3Integration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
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
	const password = "Metaso fixture 123!"
	hash, err := auth.HashPassword(password)
	must(err)
	accounts := auth.New(db.ORM, "http://127.0.0.1:3036", nil)
	tokens := map[string]string{}
	for _, role := range []string{"admin", "user", "other"} {
		actual := role
		if role == "other" {
			actual = "user"
		}
		user := auth.User{ID: "metaso-test-" + role, Email: "metaso-" + role + "@example.test",
			Role: actual, PasswordHash: hash}
		must(db.ORM.Create(&user).Error)
		_, token, err := accounts.Login(ctx, user.Email, password)
		must(err)
		tokens[role] = token
	}
	defer func() {
		db.ORM.Exec("DELETE FROM canvases WHERE owner_id LIKE 'metaso-test-%'")
		db.ORM.Exec("DELETE FROM users WHERE id LIKE 'metaso-test-%'")
		db.ORM.Exec("DELETE FROM published_models WHERE template_id = 'metaso:MiniMax-H3'")
		db.ORM.Exec("DELETE FROM provider_connections WHERE provider = 'metaso'")
	}()
	modelService, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{6}, 32)))
	must(err)
	video, err := os.ReadFile("../../storage/testdata/sample.mp4")
	must(err)
	submits, balances := 0, 0
	transport := imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host == "cdn.example.com" {
			if req.Header.Get("Authorization") != "" || req.Header.Get("X-Private") != "" {
				t.Error("provider credentials leaked to output download")
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(video))}, nil
		}
		if req.URL.Host != "metaso.cn" || req.Header.Get("Authorization") != "Bearer metaso-private-fixture" {
			t.Error("wrong host or frozen credential")
		}
		body := ""
		switch req.URL.Path {
		case "/api/minimax/v2/credits/balance":
			balances++
			body = `{"balance":100}`
		case "/api/minimax/v2/video_generation":
			submits++
			var input struct {
				Content []struct {
					Text string `json:"text"`
				} `json:"content"`
			}
			must(json.NewDecoder(req.Body).Decode(&input))
			if input.Content[0].Text == "ambiguous" {
				return nil, errors.New("fixture timeout")
			}
			body = `{"task_id":"metaso_h3_fixture"}`
		case "/api/minimax/v2/query/video_generation/metaso_h3_fixture":
			body = `{"task":{"id":"metaso_h3_fixture","model":"MiniMax-H3","status":"succeeded",` +
				`"content":{"url":"https://cdn.example.com/result.mp4"}}}`
		default:
			t.Error("unexpected upstream request", req.URL.Path)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	upstream := &apimart.Client{HTTP: &http.Client{Transport: transport}}
	store, err := storage.NewLocal(t.TempDir())
	must(err)
	media := generation.New(db, modelService, upstream, store)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, err := jobs.New(db, logger, media.Register)
	must(err)
	media.Queue = queue
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	registerModelRoutes(router, accounts, modelService)
	mediaapi.Register(router, accounts, media)
	canvasapi.Register(router, accounts, canvas.New(db.ORM))
	request := func(method, path string, body any, role string, want int) []byte {
		t.Helper()
		raw, err := json.Marshal(body)
		must(err)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if role != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[role]})
		}
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	connectionInput := models.ConnectionInput{Name: "秘塔 H3", Provider: "metaso",
		APIKey: "metaso-private-fixture", Enabled: imagePtr(true)}
	request("POST", "/api/v1/admin/connections", connectionInput, "user", 403)
	var connection models.Connection
	raw := request("POST", "/api/v1/admin/connections", connectionInput, "admin", 200)
	must(json.Unmarshal(raw, &connection))
	if bytes.Contains(raw, []byte(connectionInput.APIKey)) || connection.BaseURL != "https://metaso.cn/api/minimax/v2" {
		t.Fatal("unsafe connection response or incorrect default")
	}
	var stored models.Connection
	must(db.ORM.First(&stored, "id = ?", connection.ID).Error)
	if bytes.Contains(stored.EncryptedKey, []byte(connectionInput.APIKey)) {
		t.Fatal("unencrypted credential")
	}
	var published models.Published
	must(json.Unmarshal(request("POST", "/api/v1/admin/models", models.ModelInput{
		ConnectionID: connection.ID, TemplateID: "metaso:MiniMax-H3", Enabled: imagePtr(true),
	}, "admin", 200), &published))
	testPath := "/api/v1/admin/connections/" + connection.ID + "/test"
	request("POST", testPath, map[string]any{"version": connection.Version}, "user", 403)
	request("POST", testPath, map[string]any{"version": 0}, "admin", 409)
	request("POST", testPath, map[string]any{"version": connection.Version}, "admin", 200)
	if balances != 1 || submits != 0 {
		t.Fatal("save or connection test created paid work")
	}
	var catalog struct {
		Models []models.PublicModel `json:"models"`
	}
	raw = request("GET", "/api/v1/models", nil, "user", 200)
	must(json.Unmarshal(raw, &catalog))
	if len(catalog.Models) != 1 || !catalog.Models[0].CanGenerate || bytes.Contains(raw, []byte("metaso.cn")) ||
		bytes.Contains(raw, []byte("metaso-private-fixture")) {
		t.Fatal("public catalog is invalid or leaks connection")
	}
	model := catalog.Models[0]
	parameters := map[string]any{}
	for _, field := range model.Fields {
		parameters[field.Key] = field.Default
	}
	input := generation.Input{RequestID: "d3a00000-0000-4000-8000-000000000001",
		NodeID: "d3a00000-0000-4000-8000-000000000002", ModelID: published.ID,
		TemplateRevision: model.Revision, Prompt: "paper boat", Parameters: parameters, InputAssetIDs: []string{}}
	request("POST", "/api/v1/video-tasks", input, "", 401)
	parameters["resolution"], parameters["duration"] = "2K", float64(30)
	request("POST", "/api/v1/video-tasks", input, "user", 400)
	var count int64
	must(db.ORM.Model(&generation.Task{}).Where("model_id = ?", published.ID).Count(&count).Error)
	if count != 0 {
		t.Fatal("invalid combination left a task")
	}
	parameters["duration"] = float64(5)
	var task, replay generation.Task
	must(json.Unmarshal(request("POST", "/api/v1/video-tasks", input, "user", 201), &task))
	must(json.Unmarshal(request("POST", "/api/v1/video-tasks", input, "user", 201), &replay))
	if task.ID != replay.ID {
		t.Fatal("idempotency failed")
	}
	must(db.ORM.Table("river_job").Count(&count).Error)
	if count != 1 {
		t.Fatal("task and River job did not commit exactly once")
	}
	request("GET", "/api/v1/video-tasks/"+task.ID, nil, "other", 404)
	connectionInput.Version, connectionInput.APIKey = connection.Version, "rotated-fixture"
	connectionInput.Enabled = imagePtr(false)
	must(json.Unmarshal(request("PUT", "/api/v1/admin/connections/"+connection.ID,
		connectionInput, "admin", 200), &connection))
	request("PUT", "/api/v1/admin/connections/"+connection.ID, connectionInput, "admin", 409)
	input.RequestID = "d3a00000-0000-4000-8000-000000000003"
	request("POST", "/api/v1/video-tasks", input, "user", 404)
	worker := &generation.Worker{Service: media}
	for i := 0; i < 3; i++ {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	task, err = media.Get(ctx, "metaso-test-user", task.ID)
	must(err)
	if task.Status != "succeeded" || task.Result == nil || task.Result.ContentType != "video/mp4" || submits != 1 {
		t.Fatal("H3 video did not archive with its original connection snapshot", task.Status)
	}
	request("GET", "/api/v1/video-assets/"+task.Result.ID, nil, "other", 404)
	connectionInput.Version, connectionInput.APIKey = connection.Version, "metaso-private-fixture"
	connectionInput.Enabled = imagePtr(true)
	must(json.Unmarshal(request("PUT", "/api/v1/admin/connections/"+connection.ID,
		connectionInput, "admin", 200), &connection))
	input.Prompt = "ambiguous"
	must(json.Unmarshal(request("POST", "/api/v1/video-tasks", input, "user", 201), &task))
	for i := 0; i < 2; i++ {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	task, err = media.Get(ctx, "metaso-test-user", task.ID)
	must(err)
	if task.Status != "uncertain" || submits != 2 {
		t.Fatal("ambiguous paid request was retried")
	}
	if os.Getenv("PLATFORM_UI_FIXTURE") != "" {
		media.Canvases = canvas.New(db.ORM)
		must(queue.Start(ctx))
		defer queue.StopAndCancel(ctx)
		servePlatformUIFixture(t, router)
	}
}

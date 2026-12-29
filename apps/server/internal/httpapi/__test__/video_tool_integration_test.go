package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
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

	"github.com/pressly/goose/v3"
	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	gatewayapi "opengencanvas.local/server/internal/httpapi/gateway"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	toolsapi "opengencanvas.local/server/internal/httpapi/tools"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/teams"
)

func TestVideoToolIntegration(t *testing.T) {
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
	const password = "Video tool fixture 123!"
	hash, err := auth.HashPassword(password)
	must(err)
	accounts := auth.New(db.ORM, "http://127.0.0.1:3036", nil)
	accounts.AdminPublicURL = "http://127.0.0.1:3037"
	tokens := map[string]string{}
	for _, role := range []string{"admin", "user", "other"} {
		actual := role
		if role == "other" {
			actual = "user"
		}
		user := auth.User{ID: "video-tool-test-" + role, Email: "video-tool-" + role + "@example.test",
			Role: actual, PasswordHash: hash}
		must(db.ORM.Create(&user).Error)
		must(scope.EnsurePersonal(db.ORM, user.ID))
		_, token, err := accounts.Login(ctx, user.Email, password)
		must(err)
		tokens[role] = token
	}
	modelService, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{6}, 32)))
	must(err)
	video, err := os.ReadFile("../../storage/testdata/sample.mp4")
	must(err)
	submits, balances := 0, 0
	var cancellationPosts, recoveryPolls atomic.Int64
	var native nativeVideoFixture
	transport := imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host == "ark-native.example" || req.URL.Host == "veo-native.example" {
			return native.respond(t, req)
		}
		if req.URL.Host == "audio-reference.example" {
			return manifestAudioReferenceResponse(t, req)
		}
		if req.URL.Host == "api.apimart.ai" {
			return seedanceBillingResponse(t, req)
		}
		if req.URL.Host == "cdn.example.com" {
			if req.Header.Get("Authorization") != "" || req.Header.Get("X-Private") != "" ||
				req.Header.Get("X-Goog-Api-Key") != "" {
				t.Error("provider credentials leaked to output download")
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(video))}, nil
		}
		if req.URL.Host != "metaso.cn" || req.Header.Get("Authorization") != "Bearer video-tool-private-fixture" {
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
			switch input.Content[0].Text {
			case "exercise upstream cancellation":
				body = `{"task_id":"cancel_video_fixture"}`
			case "exercise failed recovery":
				body = `{"task_id":"recover_video_fixture"}`
			default:
				body = `{"task_id":"metaso_h3_fixture"}`
			}
		case "/api/minimax/v2/fixture/cancel_video_fixture/cancel":
			if req.Method != "POST" {
				t.Errorf("incorrect cancel method %s", req.Method)
			}
			cancellationPosts.Add(1)
			body = `{}`
		case "/api/minimax/v2/fixture/cancel_video_fixture":
			body = `{"status":"running"}`
			if cancellationPosts.Load() > 0 {
				body = `{"status":"cancelled","cost":"0.02"}`
			}
		case "/api/minimax/v2/fixture/recover_video_fixture":
			recoveryPolls.Add(1)
			body = `{"status":"completed","cost":"0.04","url":"https://cdn.example.com/recovered.mp4"}`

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
	queue, err := jobs.NewWithQueues(db, logger,
		jobs.Registration{Queue: "images", Register: media.Register},
		jobs.Registration{Queue: "image-reconcile", Register: media.RegisterReconcile})
	must(err)
	media.Queue = queue
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	registerModelRoutes(router, accounts, modelService)
	mediaapi.Register(router, accounts, media)
	toolsapi.Register(router, accounts, media)
	gatewayapi.Register(router, accounts, modelService.Directory, upstream)
	creditsapi.Register(router, accounts, modelService, upstream, store)
	media.Canvases = canvas.New(db.ORM)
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
		if role != "no-csrf" {
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, out.Code, want, out.Body.String())
		}
		if bytes.Contains(out.Body.Bytes(), []byte("video-tool-private-fixture")) {
			t.Fatal("credential in response")
		}
		return out.Body.Bytes()
	}
	connectionInput := models.ConnectionInput{Name: "秘塔 H3", Provider: "metaso",
		APIKey: "video-tool-private-fixture", Enabled: imagePtr(true)}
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
	publishScenarioModel(t, modelService, published.ID)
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
		bytes.Contains(raw, []byte("video-tool-private-fixture")) {
		t.Fatal("public catalog is invalid or leaks connection")
	}
	model := catalog.Models[0]
	if model.InputImageRole != "reference_image" || model.PromptLimit != 10000 {
		t.Fatal("public video input capabilities missing")
	}
	parameters := map[string]any{}
	for _, field := range model.Fields {
		parameters[field.Key] = field.Default
	}

	const base = "/api/v1/tools/video-generator"
	const teamID = "f3a00000-0000-4000-8000-000000000001"
	teamService := &teams.Service{DB: db.ORM}
	_, err = teamService.Create(ctx, "video-tool-test-user", teamID, "视频工作室")
	must(err)
	must(db.ORM.Create(&scope.Member{TeamID: teamID, UserID: "video-tool-test-admin",
		Role: "viewer", Active: true, Version: 1}).Error)
	teamScope := scope.TeamID(teamID)
	tokens["no-csrf"] = tokens["user"]
	upload := func(scopeID, actor, requestID string, want int) generation.Asset {
		t.Helper()
		var picture, body bytes.Buffer
		must(png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 320, 320))))
		form := multipart.NewWriter(&body)
		raw, err := json.Marshal(map[string]string{"scopeId": scopeID, "requestId": requestID})
		must(err)
		must(form.WriteField("input", string(raw)))
		file, err := form.CreateFormFile("file", "reference.png")
		must(err)
		_, err = file.Write(picture.Bytes())
		must(err)
		must(form.Close())
		req := httptest.NewRequest("POST", "/api/v1/tools/image-generator/references", &body)
		req.Header.Set("Origin", accounts.PublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("reference upload: %d want %d %s", out.Code, want, out.Body.String())
		}
		var asset generation.Asset
		if want == 201 {
			must(json.Unmarshal(out.Body.Bytes(), &asset))
		}
		return asset
	}
	upload(teamScope, "admin", "f3a00000-0000-4000-8000-000000000010", 403)
	reference := upload(teamScope, "user", "f3a00000-0000-4000-8000-000000000011", 201)
	outsideRef := upload(scope.PersonalID("video-tool-test-other"), "other",
		"f3a00000-0000-4000-8000-000000000012", 201)
	input := generation.VideoToolInput{ScopeID: teamScope, RequestID: "f3a00000-0000-4000-8000-000000000002",
		ModelID: published.ID, TemplateRevision: model.Revision, Prompt: "paper boat", Parameters: parameters,
		InputAssetIDs: []string{}, InputVideoAssetIDs: []string{}}
	request("POST", base+"/tasks", input, "", 401)
	request("POST", base+"/tasks", input, "no-csrf", 403)
	request("POST", base+"/tasks", input, "admin", 403)
	request("POST", base+"/tasks", input, "other", 404)
	// These fields must never route a tool request into a canvas or custom provider.
	request("POST", base+"/tasks", map[string]any{"scopeId": teamScope, "nodeId": teamID}, "user", 400)
	parameters["resolution"], parameters["duration"] = "2K", float64(30)
	request("POST", base+"/tasks", input, "user", 400)
	parameters["duration"] = float64(5)
	input.TemplateRevision = "stale"
	request("POST", base+"/tasks", input, "user", 409)
	input.TemplateRevision = model.Revision
	input.InputAssetIDs = []string{outsideRef.ID}
	request("POST", base+"/tasks", input, "user", 400)
	input.InputAssetIDs = []string{reference.ID}
	var task, replay generation.Task
	must(json.Unmarshal(request("POST", base+"/tasks", input, "user", 201), &task))
	must(json.Unmarshal(request("POST", base+"/tasks", input, "user", 201), &replay))
	if task.ID != replay.ID || task.Source != generation.VideoToolSource || task.CanvasID != nil || task.NodeID != "" {
		t.Fatal("incorrect identity or idempotency")
	}
	var count int64
	must(db.ORM.Table("river_job").Count(&count).Error)
	if count != 1 {
		t.Fatal("task and queue did not commit exactly once")
	}
	request("GET", base+"/requests/"+input.RequestID+"?scopeId="+teamScope, nil, "user", 200)
	request("GET", base+"/requests/"+input.RequestID+"?scopeId="+teamScope, nil, "admin", 404)
	request("GET", base+"/tasks/"+task.ID+"?scopeId="+teamScope, nil, "admin", 200)
	request("GET", base+"/tasks/"+task.ID+"?scopeId="+teamScope, nil, "other", 404)
	request("GET", base+"/tasks/"+task.ID+"?scopeId="+scope.PersonalID("video-tool-test-user"), nil, "user", 404)
	input.Prompt = "changed"
	request("POST", base+"/tasks", input, "user", 409)
	input.Prompt, input.ScopeID = "paper boat", scope.PersonalID("video-tool-test-user")
	request("POST", base+"/tasks", input, "user", 409)
	input.ScopeID = teamScope
	// Force a queue error after task/charge/reservation writes; the entire transaction must roll back.
	counts := func() [4]int64 {
		t.Helper()
		var n [4]int64
		for i, table := range []string{
			"image_tasks", "river_job", "credit_execution_charges", "resource_reservations",
		} {
			must(db.ORM.Table(table).Count(&n[i]).Error)
		}
		return n
	}
	before := counts()
	must(db.ORM.Exec(`CREATE FUNCTION video_tool_reject() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'fixture queue rollback'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER video_tool_rollback BEFORE INSERT ON river_job
    FOR EACH ROW EXECUTE FUNCTION video_tool_reject()`).Error)
	input.RequestID = "f3a00000-0000-4000-8000-000000000003"
	request("POST", base+"/tasks", input, "user", 500)
	if counts() != before {
		t.Fatal("queue failure did not roll back task, charge and reservation")
	}
	must(db.ORM.Exec("DROP TRIGGER video_tool_rollback ON river_job").Error)
	request("GET", base+"/requests/"+input.RequestID+"?scopeId="+teamScope, nil, "user", 404)
	if submits != 0 {
		t.Fatal("reads or configuration dispatched paid work")
	}
	// An ordinary video listing and the image tool history cannot absorb independent video work.
	var legacy struct {
		Tasks []generation.Task `json:"tasks"`
	}
	must(json.Unmarshal(request("GET", "/api/v1/video-tasks?scopeId="+teamScope, nil, "user", 200), &legacy))
	if len(legacy.Tasks) != 0 {
		t.Fatal("video tool polluted ordinary video listing")
	}
	request("GET", base+"/tasks?scopeId="+teamScope+"&cursor=invalid", nil, "user", 400)
	var history generation.ImageToolPage
	must(json.Unmarshal(request("GET", base+"/tasks?scopeId="+teamScope+"&status=active&search=boat",
		nil, "admin", 200), &history))
	if len(history.Tasks) != 1 {
		t.Fatal("team history/filtering missing")
	}
	must(json.Unmarshal(request("GET", "/api/v1/tools/image-generator/tasks?scopeId="+teamScope,
		nil, "user", 200), &history))
	if len(history.Tasks) != 0 {
		t.Fatal("video leaked to image history")
	}
	// A configuration change cannot alter an accepted runtime snapshot.
	connectionInput.Version, connectionInput.APIKey = connection.Version, "rotated-fixture"
	connectionInput.Enabled = imagePtr(false)
	must(json.Unmarshal(request("PUT", "/api/v1/admin/connections/"+connection.ID,
		connectionInput, "admin", 200), &connection))
	request("POST", base+"/tasks", input, "user", 404)
	worker := &generation.Worker{Service: media}
	for i := 0; i < 4; i++ {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	must(json.Unmarshal(request("GET", base+"/tasks/"+task.ID+"?scopeId="+teamScope, nil, "user", 200), &task))
	if task.Status != "succeeded" || task.Result == nil || task.Result.ContentType != "video/mp4" || submits != 1 {
		t.Fatal("video did not archive", task.Status)
	}
	request("GET", task.Result.URL, nil, "admin", 200)
	request("GET", task.Result.URL, nil, "other", 404)
	var reuse generation.VideoToolReuse
	must(json.Unmarshal(request("GET", base+"/tasks/"+task.ID+"/input?scopeId="+teamScope, nil, "admin", 200), &reuse))
	if reuse.Task.Prompt != "paper boat" || reuse.Task.TemplateRevision != model.Revision ||
		len(reuse.References) != 1 || reuse.References[0].ID != reference.ID {
		t.Fatal("reuse lost input snapshot")
	}
	// Migration rollback refuses to erase or fabricate standalone identities.
	if err := goose.DownToContext(ctx, db.SQL, "../../database/migrations", 55); err == nil {
		t.Fatal("rollback accepted live video history")
	}
	must(database.Migrate(ctx, db))
	connectionInput.Version, connectionInput.APIKey = connection.Version, "video-tool-private-fixture"
	connectionInput.Enabled = imagePtr(true)
	must(json.Unmarshal(request("PUT", "/api/v1/admin/connections/"+connection.ID,
		connectionInput, "admin", 200), &connection))
	input.Prompt = "ambiguous"
	must(json.Unmarshal(request("POST", base+"/tasks", input, "user", 201), &task))
	for i := 0; i < 3; i++ {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	task, err = media.Get(ctx, "video-tool-test-user", task.ID)
	must(err)
	if task.Status != "uncertain" || submits != 2 {
		t.Fatal("ambiguous POST was retried")
	}
	checkVideoToolUpload(t, router, accounts.PublicURL, tokens)
	t.Run("seedance-price", func(t *testing.T) { testSeedanceVideoPricing(t, media, store, request) })
	t.Run("reference-audio", func(t *testing.T) { testVideoAudioReference(t, media, store, request) })
	t.Run("retake", func(t *testing.T) { testVideoRetake(t, media, request) })
	if os.Getenv("PLATFORM_UI_FIXTURE") != "" {
		if os.Getenv("MEDIA_ACTION_UI_FIXTURE") != "" {
			setupVideoActionTests(t, db, media, input, model, request, false)
		}
		must(queue.Start(ctx))
		defer queue.StopAndCancel(ctx)
		servePlatformUIFixture(t, router)
		return
	}
	t.Run("media-actions", func(t *testing.T) {
		cancelTarget, recoverTarget := setupVideoActionTests(t, db, media, input, model, request, true)
		nativeTasks := prepareNativeVideoCancellation(t, media, teamScope, request)
		must(queue.Start(ctx))
		defer queue.StopAndCancel(ctx)
		waitForVideoAction(t, cancelTarget, "confirmed", teamScope, request)
		result := waitForVideoAction(t, recoverTarget, "completed", teamScope, request)
		if cancellationPosts.Load() != 1 || recoveryPolls.Load() != 1 ||
			result.Result == nil || result.Billing.State != "released" {
			t.Fatalf("duplicate upstream call, missing video, or changed wallet outcome: %+v", result.Billing)
		}
		var recovered credits.ExecutionCharge
		must(db.ORM.Take(&recovered, "business_id=?", "media:"+recoverTarget.ID).Error)
		if recovered.SupplierBillJSON == nil || !strings.Contains(*recovered.SupplierBillJSON, "0.04") ||
			recovered.Consumed == nil || *recovered.Consumed != 0 {
			t.Fatal("recovery should record procurement without charging the user")
		}
		request("GET", result.Result.URL, nil, "other", 404)
		checkNativeVideoCancellation(t, nativeTasks, &native, teamScope, request)
	})
}

func setupVideoActionTests(t *testing.T, db *database.DB, media *generation.Service, in generation.VideoToolInput,
	model models.PublicModel, request func(string, string, any, string, int) []byte, submitActions bool,
) (generation.Task, generation.Task) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	ctx := t.Context()
	const base = "/api/v1/tools/video-generator/tasks"
	queueVideo := func(id, prompt string) generation.Task {
		t.Helper()
		var task generation.Task
		in.RequestID, in.Prompt, in.TemplateRevision = id, prompt, model.Revision
		must(json.Unmarshal(request("POST", base, in, "user", 201), &task))
		return task
	}
	postCancel := func(task generation.Task, actor string, code int) []byte {
		return request("POST", "/api/v1/media-tasks/"+task.ID+"/cancel", nil, actor, code)
	}
	early := queueVideo("f3a00000-0000-4000-8000-0000000000bc", "cancel while queued")
	postCancel(early, "other", 404)
	postCancel(early, "admin", 403)
	var earlyAction generation.MediaTaskAction
	must(json.Unmarshal(postCancel(early, "user", 202), &earlyAction))
	if earlyAction.Status != "confirmed" {
		t.Fatal("queued cancellation did not complete synchronously")
	}
	worker := &generation.Worker{Service: media}
	for _, tc := range []struct {
		prompt, id string
	}{
		{"exercise upstream cancellation", "f3a00000-0000-4000-8000-0000000000bd"},
		{"exercise failed recovery", "f3a00000-0000-4000-8000-0000000000be"},
	} {
		task := queueVideo(tc.id, tc.prompt)
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
		must(db.ORM.First(&task, "id=?", task.ID).Error)
		if task.Status != "processing" || task.UpstreamTaskID == "" {
			t.Fatal("fixture did not submit", task.Status, task.ErrorCode)
		}
		var snapshot map[string]any
		must(media.Models.OpenExecution(task.ID, task.EncryptedRuntime, &snapshot))
		protocol := snapshot["Protocol"].(map[string]any)
		protocol["manifest"] = models.Manifest{Version: 1, SubmitPath: "/fixture", ModelField: "model",
			PromptField: "prompt", ResultPath: "url", Bill: &models.ManifestBill{AmountPath: "cost", Currency: "USD"},
			Poll: &models.ManifestPoll{Path: "/fixture/{id}", IDPath: "id", StatusPath: "status",
				States: map[string]string{
					"completed": "completed", "failed": "failed", "cancelled": "cancelled", "running": "processing",
				}},
			Cancel: &models.ManifestCancel{Method: "POST", Path: "/fixture/{id}/cancel"}}
		encrypted, err := media.Models.SealExecution(task.ID, snapshot)
		must(err)
		must(db.ORM.Model(&task).Update("encrypted_runtime", encrypted).Error)
		if tc.prompt == "exercise failed recovery" {
			must(db.ORM.Model(&task).Update("started_at", time.Now().Add(-time.Hour)).Error)
			_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
			var charge credits.ExecutionCharge
			must(db.ORM.Take(&charge, "business_id=?", "media:"+task.ID).Error)
			request("POST", "/api/v1/admin/credits/executions/"+charge.ID+"/reconcile", credits.ReconcileInput{
				RequestID: "f3a00000-0000-4000-8000-0000000000bf", Version: charge.Version, Outcome: "released",
				Reason: "fixture supplier statement review",
			}, "admin", 200)
		}
	}
	var cancel, recover generation.Task
	must(db.ORM.Take(&cancel, "request_id=?", "f3a00000-0000-4000-8000-0000000000bd").Error)
	must(db.ORM.Take(&recover, "request_id=?", "f3a00000-0000-4000-8000-0000000000be").Error)
	if !submitActions {
		return cancel, recover
	}
	var first, second generation.MediaTaskAction
	must(json.Unmarshal(postCancel(cancel, "user", 202), &first))
	must(json.Unmarshal(postCancel(cancel, "user", 202), &second))
	if first.ID == "" || first.ID != second.ID {
		t.Fatal("same cancellation created a second action")
	}
	request("POST", "/api/v1/video-tasks/"+recover.ID+"/recover", nil, "other", 404)
	request("POST", "/api/v1/admin/video-task-recoveries", map[string]any{"items": []map[string]string{
		{"taskId": recover.ID, "resultUrl": "https://127.0.0.1/clip.mp4", "evidence": "fixture"},
	}}, "user", 403)
	reply := request("POST", "/api/v1/admin/video-task-recoveries", map[string]any{"items": []map[string]string{
		{"taskId": recover.ID, "resultUrl": "https://127.0.0.1/clip.mp4", "evidence": "fixture"},
		{"taskId": "f3a00000-0000-4000-8000-0000000000ff"},
	}}, "admin", 202)
	if !bytes.Contains(reply, []byte("invalid_image_generation")) ||
		!bytes.Contains(reply, []byte("image_task_not_found")) {
		t.Fatalf("batch did not return independent item results: %s", reply)
	}
	request("POST", "/api/v1/video-tasks/"+recover.ID+"/recover", nil, "user", 202)
	request("GET", "/api/v1/admin/media-tasks/"+recover.ID+"/actions", nil, "user", 403)
	return cancel, recover
}

func waitForVideoAction(t *testing.T, task generation.Task, status, scopeID string,
	request func(string, string, any, string, int) []byte,
) generation.Task {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for range 120 {
		raw := request("GET", "/api/v1/tools/video-generator/tasks/"+task.ID+"?scopeId="+scopeID, nil, "user", 200)
		if err := json.Unmarshal(raw, &task); err != nil {
			t.Fatal(err)
		}
		if task.MediaAction != nil && task.MediaAction.Status == status {
			return task
		}
		if time.Now().After(deadline) {
			break
		}
		time.Sleep(250 * time.Millisecond)
	}
	t.Fatalf("task %s did not reach action %s: %+v", task.ID, status, task.MediaAction)
	return generation.Task{}
}

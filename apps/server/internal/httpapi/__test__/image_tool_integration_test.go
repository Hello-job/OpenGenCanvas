package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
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
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pressly/goose/v3"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	toolsapi "opengencanvas.local/server/internal/httpapi/tools"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/teams"
)

func TestImageToolIntegration(t *testing.T) { imageToolScenario(t, "full") }

func TestImageResizeIntegration(t *testing.T) { imageToolScenario(t, "resize") }

func TestImageReferencePricingIntegration(t *testing.T) { imageToolScenario(t, "pricing") }

func TestSelectedPosterIntegration(t *testing.T) { imageToolScenario(t, "poster") }

func imageToolScenario(t *testing.T, scenario string) {
	referencePricing := scenario == "pricing"
	t.Helper()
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
	const password = "Image tool fixture 123!"
	hash, err := auth.HashPassword(password)
	must(err)
	publicURL := "http://127.0.0.1:3031"
	if scenario != "full" {
		if fixtureURL := os.Getenv("IMAGE_TOOL_UI_WEB_URL"); fixtureURL != "" {
			publicURL = fixtureURL
		}
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	if referencePricing {
		accounts.AdminPublicURL = os.Getenv("IMAGE_TOOL_UI_ADMIN_URL")
	}
	tokens := map[string]string{}
	for _, name := range []string{"owner", "viewer", "outside"} {
		role := "user"
		if name == "owner" {
			role = "admin"
		}
		user := auth.User{ID: "image-tool-" + name, Email: "image-tool-" + name + "@example.test",
			Role: role, PasswordHash: hash}
		must(db.ORM.Create(&user).Error)
		must(scope.EnsurePersonal(db.ORM, user.ID))
		_, token, err := accounts.Login(ctx, user.Email, password)
		must(err)
		tokens[name] = token
	}
	var seq atomic.Int64
	id := func() string { return fmt.Sprintf("d3710000-0000-4000-8000-%012d", seq.Add(1)) }
	teamID := id()
	teamService := &teams.Service{DB: db.ORM}
	_, err = teamService.Create(ctx, "image-tool-owner", teamID, "图片工作室")
	must(err)
	must(db.ORM.Create(&scope.Member{TeamID: teamID, UserID: "image-tool-viewer",
		Role: "viewer", Active: true, Version: 1}).Error)
	teamScope := scope.TeamID(teamID)
	modelService, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32)))
	must(err)
	connection, err := modelService.SaveConnection(ctx, "", models.ConnectionInput{
		Name: "Image tool fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1",
		APIKey: "image-tool-frozen-key", Enabled: imagePtr(true),
	})
	must(err)
	published, err := modelService.SaveModel(ctx, "", models.ModelInput{
		ConnectionID: connection.ID, TemplateID: "apimart:seedream-4.5", Enabled: imagePtr(true),
	})
	must(err)
	definition, err := modelService.ChannelDefinition(ctx, published.ID)
	must(err)
	model := definition.PublicModel
	creditService := &credits.Service{DB: db.ORM, Models: modelService}
	_, err = creditService.Publish(ctx, "image-tool-owner", published.ID, credits.PriceInput{
		TemplateRevision: model.Revision,
		Rules:            []credits.Rule{{When: map[string]any{}, Unit: "request", Rate: "1000"}},
	})
	must(err)
	listFixture(t, creditService, "image-tool-owner", published.ID, 1)
	var picture bytes.Buffer
	must(png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 640, 360))))
	var submits atomic.Int32
	var modes sync.Map
	var recoverReady atomic.Bool
	var polls atomic.Int32
	upstream := &apimart.Client{HTTP: &http.Client{}}
	upstream.HTTP.Transport = imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host == "media.example.com" {
			if req.Header.Get("Authorization") != "" {
				t.Error("credential leaked to result download")
			}
			return &http.Response{StatusCode: 200, Header: make(http.Header),
				Body: io.NopCloser(bytes.NewReader(picture.Bytes()))}, nil
		}
		if req.Header.Get("Authorization") != "Bearer image-tool-frozen-key" {
			t.Error("missing frozen credential")
		}
		body, status := "", 200
		switch {
		case scenario == "resize" && req.URL.Path == "/v1/uploads/images":
			body = `{"url":"https://media.example.com/input.png"}`
		case req.URL.Path == "/v1/images/generations":
			var input apimart.ImageInput
			must(json.NewDecoder(req.Body).Decode(&input))
			n := submits.Add(1)
			if scenario == "resize" {
				if input.N != 1 || input.Resolution != "2K" || len(input.Images) != 1 ||
					(input.Model != "gemini-nano-banana-3" && input.Model != "seedream-5-0-pro") ||
					!(input.Size == "1:1" && strings.Contains(input.Prompt, "320 × 320") ||
						input.Size == "9:16" && strings.Contains(input.Prompt, "270 × 480")) {
					t.Errorf("wrong resize request: model=%s size=%s", input.Model, input.Size)
				}
			} else if input.N != 1 || input.Model != "seedream-4.5" {
				t.Error("incorrect dispatch contract")
			}
			if input.Prompt == "uncertain" {
				return nil, io.ErrUnexpectedEOF
			}
			if input.Prompt == "rejected" {
				body, status = `{"error":{"message":"invalid input"}}`, 400
			} else {
				modes.Store(fmt.Sprintf("tool_%d", n), input.Prompt)
				body = fmt.Sprintf(`{"code":200,"data":[{"task_id":"tool_%d","status":"submitted"}]}`, n)
			}
		case strings.HasPrefix(req.URL.Path, "/v1/tasks/tool_"):
			polls.Add(1)
			mode, _ := modes.Load(strings.TrimPrefix(req.URL.Path, "/v1/tasks/"))
			if mode == "recoverable" && !recoverReady.Load() {
				return nil, outbound.ErrBlocked
			}
			if mode == "safety-billed" {
				body = `{"code":200,"data":{"status":"failed","error":{"code":"task_failed",` +
					`"message":"Your request did not pass content safety review. ` +
					`This task is billed for input only, with no output cost."}}}`
				break
			}
			if mode == "provider-failed" {
				body = `{"code":200,"data":{"status":"failed","error":{"code":"task_failed"}}}`
				break
			}
			body = `{"code":200,"data":{"status":"completed","result":{
            "images":[{"url":["https://media.example.com/image.png"]}]}}}`
		default:
			return nil, fmt.Errorf("unexpected fixture path: %s", req.URL.Path)
		}
		return &http.Response{StatusCode: status, Header: make(http.Header),
			Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	store, err := storage.NewLocal(t.TempDir())
	must(err)
	service := generation.New(db, modelService, upstream, store)
	service.Canvases = canvas.New(db.ORM)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, err := jobs.NewWithQueues(db, logger,
		jobs.Registration{Queue: "images", Register: service.Register},
		jobs.Registration{Queue: "image-reconcile", Register: service.RegisterReconcile})
	must(err)
	service.Queue = queue
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	registerModelRoutes(router, accounts, modelService)
	mediaapi.Register(router, accounts, service)
	creditsapi.Register(router, accounts, modelService, service.Upstream, store)
	toolsapi.Register(router, accounts, service)
	canvasapi.Register(router, accounts, service.Canvases)
	request := func(method, path string, body any, actor string, csrf bool, want int) []byte {
		t.Helper()
		raw, err := json.Marshal(body)
		must(err)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if actor != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		}
		if csrf {
			req.Header.Set("Origin", publicURL)
			req.Header.Set("X-OpenGenCanvas-Request", "1")
			req.Header.Set("Content-Type", "application/json")
		}
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s got %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		if strings.Contains(out.Body.String(), "image-tool-frozen-key") {
			t.Fatal("credential in response")
		}
		return out.Body.Bytes()
	}
	upload := func(requestID, scopeID, actor string, data []byte, want int) assets.Asset {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		raw, err := json.Marshal(map[string]string{"requestId": requestID, "scopeId": scopeID})
		must(err)
		must(form.WriteField("input", string(raw)))
		file, err := form.CreateFormFile("file", "reference.png")
		must(err)
		_, err = file.Write(data)
		must(err)
		must(form.Close())
		req := httptest.NewRequest("POST", "/api/v1/tools/image-generator/references", &body)
		req.Header.Set("Origin", publicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("upload got %d want %d: %s", out.Code, want, out.Body.String())
		}
		var asset assets.Asset
		if want == 201 {
			must(json.Unmarshal(out.Body.Bytes(), &asset))
		}
		return asset
	}
	const path = "/api/v1/tools/image-generator/tasks"
	in := generation.ImageToolInput{Count: 2, ScopeID: teamScope, RequestID: id(), ModelID: model.ID,
		TemplateRevision: model.Revision, Prompt: "studio still life",
		Parameters: map[string]any{"resolution": "2K", "ratio": "16:9"}, InputAssetIDs: []string{}}
	waitTask := func(taskID, want string) generation.Task {
		t.Helper()
		deadline := time.Now().Add(20 * time.Second)
		for {
			var task generation.Task
			must(json.Unmarshal(request("GET", path+"/"+taskID+"?scopeId="+teamScope,
				nil, "owner", false, 200), &task))
			if task.Status == want {
				return task
			}
			if time.Now().After(deadline) {
				t.Fatalf("task timed out: %s wanted %s: %s", task.Status, want, task.ErrorCode)
			}
			time.Sleep(50 * time.Millisecond)
		}
	}
	if scenario == "resize" {
		asset := upload(id(), teamScope, "owner", picture.Bytes(), 201)
		in.InputAssetIDs = []string{asset.ID}
		in.Prompt = ""
		must(queue.Start(ctx))
		defer queue.StopAndCancel(ctx)
		for _, template := range []string{"apimart:gemini-nano-banana-3", "apimart:seedream-5-0-pro"} {
			row, err := modelService.SaveModel(ctx, "", models.ModelInput{
				ConnectionID: connection.ID, TemplateID: template, Enabled: imagePtr(true),
			})
			must(err)
			publishScenarioModel(t, modelService, row.ID)
			def, err := modelService.ChannelDefinition(ctx, row.ID)
			must(err)
			in.RequestID, in.ModelID, in.TemplateRevision = id(), row.ID, def.Revision
			in.Creation = &generation.ImageCreationSelection{
				ID: id(), TemplateID: "image-resize", TemplateRevision: "image-resize-v1",
				Targets: []generation.ImageAdaptationTarget{
					{Width: 320, Height: 320, Ratio: "1:1"},
					{Width: 270, Height: 480, Ratio: "9:16"},
				},
			}
			var batch generation.ImageToolBatch
			must(json.Unmarshal(request("POST", path, in, "owner", true, 201), &batch))
			if len(batch.Tasks) != len(in.Creation.Targets) {
				t.Fatal("one task is required for each target")
			}
			for i, task := range batch.Tasks {
				want := in.Creation.Targets[i]
				got := waitTask(task.ID, "succeeded").Result
				if got == nil || got.Width != want.Width || got.Height != want.Height {
					t.Fatalf("%s: expected %dx%d at index %d", template, want.Width, want.Height, i)
				}
			}
		}
		if submits.Load() != 4 {
			t.Fatal("unexpected number of resize requests", submits.Load())
		}
		return
	}
	if scenario == "poster" {
		for range 4 {
			asset := upload(id(), teamScope, "owner", picture.Bytes(), 201)
			in.InputAssetIDs = append(in.InputAssetIDs, asset.ID)
		}
		version := int64(1)
		in.ProductToolVersion = &version
		must(queue.Start(ctx))
		defer queue.StopAndCancel(ctx)
		setupEcommerceConfiguration(t, in, request, submits.Load)
		enablePosterResolution(t, &in, request, id)
		testSelectedPoster(t, in, request, id, waitTask)
		serveImageToolFixture(t, router)
		return
	}
	if referencePricing {
		first := upload(id(), teamScope, "owner", picture.Bytes(), 201)
		second := upload(id(), teamScope, "owner", picture.Bytes(), 201)
		foreign := upload(id(), scope.PersonalID("image-tool-owner"), "owner", picture.Bytes(), 201)
		in.InputAssetIDs = []string{first.ID, second.ID}
		must(queue.Start(ctx))
		defer queue.StopAndCancel(ctx)
		testImageReferencePricing(t, in, foreign.ID, request, waitTask)
		serveImageToolFixture(t, router)
		return
	}
	request("POST", path, in, "", true, 401)
	request("POST", path, in, "owner", false, 403)
	request("POST", path, in, "viewer", true, 403)
	request("POST", path, in, "outside", true, 404)
	uploadID := id()
	asset := upload(uploadID, teamScope, "owner", picture.Bytes(), 201)
	if upload(uploadID, teamScope, "owner", picture.Bytes(), 201).ID != asset.ID {
		t.Fatal("upload replay changed asset")
	}
	upload(uploadID, teamScope, "owner", []byte("invalid"), 400)
	upload(uploadID, scope.PersonalID("image-tool-owner"), "owner", picture.Bytes(), 409)
	upload(id(), teamScope, "viewer", picture.Bytes(), 403)
	upload(id(), teamScope, "outside", picture.Bytes(), 404)
	request("GET", "/api/v1/image-assets/"+asset.ID, nil, "viewer", false, 200)
	request("GET", "/api/v1/image-assets/"+asset.ID, nil, "outside", false, 404)
	in.InputAssetIDs = []string{asset.ID}
	var batch generation.ImageToolBatch
	must(json.Unmarshal(request("POST", path, in, "owner", true, 201), &batch))
	if len(batch.Tasks) != 2 || batch.Tasks[0].NodeID != "" || batch.Tasks[0].CanvasID != nil ||
		batch.Tasks[0].Source != generation.ImageToolSource {
		t.Fatal("tool task has canvas identity")
	}
	var replay generation.ImageToolBatch
	must(json.Unmarshal(request("POST", path, in, "owner", true, 201), &replay))
	if replay.Tasks[0].ID != batch.Tasks[0].ID {
		t.Fatal("replay created a new task")
	}
	receiptPath := "/api/v1/tools/image-generator/requests/" + in.RequestID + "?scopeId=" + teamScope
	request("GET", receiptPath, nil, "owner", false, 200)
	request("GET", receiptPath, nil, "viewer", false, 404)
	itemPath := path + "/" + batch.Tasks[0].ID
	request("GET", itemPath+"?scopeId="+teamScope, nil, "viewer", false, 200)
	request("GET", itemPath+"?scopeId="+teamScope, nil, "outside", false, 404)
	var original generation.ImageToolReuse
	must(json.Unmarshal(request("GET", itemPath+"/input?scopeId="+teamScope, nil, "viewer", false, 200), &original))
	if original.Count != 2 || len(original.References) != 1 || original.References[0].ID != asset.ID ||
		original.Task.TemplateRevision != in.TemplateRevision || original.Task.Prompt != in.Prompt {
		t.Fatal("reuse lost frozen inputs")
	}
	request("GET", itemPath+"/input?scopeId="+scope.PersonalID("image-tool-viewer"), nil, "viewer", false, 404)
	request("GET", itemPath+"/input?scopeId="+teamScope, nil, "outside", false, 404)
	changed := in
	changed.Count = 3
	request("POST", path, changed, "owner", true, 409)
	bad := in
	bad.RequestID = id()
	bad.ScopeID = scope.PersonalID("image-tool-owner")
	request("POST", path, bad, "owner", true, 400)
	bad = in
	bad.RequestID = id()
	bad.InputAssetIDs = []string{asset.ID, asset.ID}
	request("POST", path, bad, "owner", true, 400)
	bad = in
	bad.RequestID = id()
	bad.TemplateRevision = "stale"
	request("POST", path, bad, "owner", true, 409)
	request("POST", "/api/v1/image-tasks", map[string]any{
		"requestId": id(), "nodeId": id(), "modelId": model.ID, "templateRevision": model.Revision,
		"prompt": "no canvas", "parameters": in.Parameters, "inputAssetIds": []string{},
	}, "owner", true, 400)
	request("GET", path+"?scopeId="+teamScope, nil, "viewer", false, 200)
	request("GET", path+"?scopeId="+teamScope, nil, "outside", false, 404)
	if string(request("GET", "/api/v1/image-tasks?scopeId="+teamScope, nil, "owner", false, 200)) != "{\"tasks\":[]}" {
		t.Fatal("canvas history contains tool tasks")
	}
	counts := func() string {
		values := []int64{}
		for _, table := range []string{"image_tasks", "river_job", "image_tool_requests",
			"credit_execution_charges", "resource_reservations"} {
			var count int64
			must(db.ORM.Table(table).Count(&count).Error)
			values = append(values, count)
		}
		return fmt.Sprint(values)
	}
	var styleCatalog struct {
		Styles []generation.ImageStyle `json:"styles"`
	}
	request("GET", "/api/v1/tools/image-generator/styles", nil, "", false, 401)
	must(json.Unmarshal(request("GET", "/api/v1/tools/image-generator/styles",
		nil, "viewer", false, 200), &styleCatalog))
	if len(styleCatalog.Styles) != 32 {
		t.Fatal("incomplete style library")
	}
	style := styleCatalog.Styles[0]
	invalidStyle := in
	invalidStyle.RequestID = id()
	invalidStyle.Style = &generation.ImageStyleSelection{ID: "untrusted", Revision: style.Revision}
	beforeStyles := counts()
	request("POST", path, invalidStyle, "owner", true, 400)
	invalidStyle.Style = &generation.ImageStyleSelection{ID: style.ID, Revision: "stale"}
	request("POST", path, invalidStyle, "owner", true, 409)
	if counts() != beforeStyles {
		t.Fatal("invalid style committed work")
	}
	before := counts()
	rollback := in
	rollback.RequestID = id()
	rollback.Prompt = "rollback"
	rollback.Style = &generation.ImageStyleSelection{ID: style.ID, Revision: style.Revision}
	must(db.ORM.Exec(`CREATE FUNCTION tool_fixture_reject() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'fixture rollback'; END $$`).Error)
	must(db.ORM.Exec(fmt.Sprintf(`CREATE TRIGGER tool_fixture_rollback BEFORE INSERT ON image_tool_requests
        FOR EACH ROW WHEN (NEW.request_id='%s') EXECUTE FUNCTION tool_fixture_reject()`, rollback.RequestID)).Error)
	request("POST", path, rollback, "owner", true, 500)
	if counts() != before {
		t.Fatal("failed receipt did not roll back tasks, jobs, credits and reservations")
	}
	must(db.ORM.Exec("DROP TRIGGER tool_fixture_rollback ON image_tool_requests").Error)
	if submits.Load() != 0 {
		t.Fatal("reads/uploads/saves dispatched before worker start")
	}
	// Build pre-upgrade accepted failures while no worker is running.
	legacyIDs := []string{}
	for _, manual := range []bool{false, true} {
		legacy := in
		legacy.Count, legacy.ScopeID, legacy.RequestID = 1, scope.PersonalID("image-tool-owner"), id()
		legacy.InputAssetIDs = []string{}
		var accepted generation.ImageToolBatch
		must(json.Unmarshal(request("POST", path, legacy, "owner", true, 201), &accepted))
		taskID := accepted.Tasks[0].ID
		legacyIDs = append(legacyIDs, taskID)
		must(db.ORM.Model(&generation.Task{}).Where("id=?", taskID).Updates(map[string]any{
			"status": "failed", "upstream_task_id": "legacy_accepted", "error_code": "upstream_generation_failed",
		}).Error)
		must(db.ORM.Model(&credits.ExecutionCharge{}).Where("business_id=?", "media:"+taskID).Updates(map[string]any{
			"state": "released", "upstream_state": "failed", "consumed": 0,
		}).Error)
		if manual {
			var charge credits.ExecutionCharge
			must(db.ORM.Where("business_id=?", "media:"+taskID).First(&charge).Error)
			must(db.ORM.Create(&credits.ExecutionEvent{ChargeID: charge.ID, EventKey: "reconcile:" + id(),
				State: "released", UpstreamState: "failed", Reason: "manual verification",
				ActorID: "image-tool-owner"}).Error)
		}
	}
	// Replay the historical data repair in its own migration journal. The current
	// schema includes irreversible wallet conversions and cannot be downgraded.
	repair, err := goose.NewProvider(goose.DialectPostgres, db.SQL, os.DirFS("../../database/migrations"),
		goose.WithTableName("image_repair_fixture_versions"))
	must(err)
	_, err = repair.ApplyVersion(ctx, 53, true)
	must(err)
	for index, taskID := range legacyIDs {
		var charge credits.ExecutionCharge
		must(db.ORM.Where("business_id=?", "media:"+taskID).First(&charge).Error)
		if index == 0 && (charge.State != "uncertain" || charge.Consumed != nil) {
			t.Fatal("migration asserted a free accepted failure")
		}
		if index == 1 && charge.State != "released" {
			t.Fatal("migration overwrote manual reconciliation")
		}
	}
	must(queue.Start(ctx))
	defer queue.StopAndCancel(ctx)
	deadline := time.Now().Add(20 * time.Second)
	for {
		var page generation.ImageToolPage
		must(json.Unmarshal(request("GET", path+"?scopeId="+teamScope, nil, "viewer", false, 200), &page))
		if len(page.Tasks) == 2 && page.Tasks[0].Status == "succeeded" && page.Tasks[1].Status == "succeeded" {
			if page.Tasks[0].Result == nil || page.Tasks[0].Billing == nil || page.Tasks[0].Billing.State != "settled" {
				t.Fatal("success before archive/billing")
			}
			request("GET", page.Tasks[0].Result.URL, nil, "viewer", false, 200)
			request("GET", page.Tasks[0].Result.URL, nil, "outside", false, 404)
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("archive timed out: %+v", page.Tasks)
		}
		time.Sleep(50 * time.Millisecond)
	}
	if submits.Load() != 2 {
		t.Fatal("replay charged twice")
	}
	for _, mode := range []string{"safety-billed", "provider-failed", "rejected", "uncertain", "recoverable"} {
		input := in
		input.Count, input.RequestID, input.Prompt = 1, id(), mode
		var accepted generation.ImageToolBatch
		must(json.Unmarshal(request("POST", path, input, "owner", true, 201), &accepted))
		taskID := accepted.Tasks[0].ID
		want := "failed"
		if mode == "uncertain" || mode == "recoverable" {
			want = "uncertain"
		}
		task := waitTask(taskID, want)
		if task.Billing == nil {
			t.Fatal("missing billing")
		}
		if mode == "rejected" {
			if task.Billing.State != "released" || task.Billing.Consumed == nil || *task.Billing.Consumed != "0" {
				t.Fatal("pre-accept rejection was not released")
			}
		} else if task.Billing.State != "uncertain" || task.Billing.Consumed != nil {
			t.Fatal("accepted/ambiguous failure was treated as free")
		}
		if mode == "safety-billed" && (task.Billing.Reason != "upstream_input_billed" || !task.CanReconcile) {
			t.Fatal("input-only billing fact lost")
		}
		reconcilePath := path + "/" + taskID + "/reconcile"
		lookup := map[string]string{"scopeId": teamScope}
		if mode == "uncertain" {
			if task.CanReconcile {
				t.Fatal("unknown submission became resubmittable")
			}
			request("POST", reconcilePath, lookup, "owner", true, 400)
		}
		if mode != "recoverable" {
			continue
		}
		request("POST", reconcilePath, lookup, "owner", false, 403)
		request("POST", reconcilePath, lookup, "viewer", true, 403)
		request("POST", reconcilePath, lookup, "outside", true, 404)
		// Queue failure must roll back the task transition and its job together.
		must(db.ORM.Exec(`CREATE FUNCTION recovery_fixture_reject() RETURNS trigger LANGUAGE plpgsql
            AS $$ BEGIN RAISE EXCEPTION 'fixture recovery rollback'; END $$`).Error)
		must(db.ORM.Exec(`CREATE TRIGGER recovery_fixture_rollback BEFORE INSERT ON river_job
            FOR EACH ROW WHEN (NEW.kind='opengencanvas.image.reconcile.v1')
            EXECUTE FUNCTION recovery_fixture_reject()`).Error)
		request("POST", reconcilePath, lookup, "owner", true, 500)
		if waitTask(taskID, "uncertain").Status != "uncertain" {
			t.Fatal("recovery rollback failed")
		}
		must(db.ORM.Exec("DROP TRIGGER recovery_fixture_rollback ON river_job").Error)
		must(db.ORM.Model(&generation.Task{}).Where("id=?", taskID).
			Update("started_at", time.Now().Add(-24*time.Hour)).Error)
		beforePost, beforePoll := submits.Load(), polls.Load()
		recoverReady.Store(true)
		request("POST", reconcilePath, lookup, "owner", true, 202)
		request("POST", reconcilePath, lookup, "owner", true, 202)
		recovered := waitTask(taskID, "succeeded")
		if recovered.ID != taskID || recovered.Result == nil || recovered.Billing.State != "settled" ||
			submits.Load() != beforePost || polls.Load() <= beforePoll {
			t.Fatal("lookup did not recover and archive the original task without POST")
		}
		var recoveryJobs int64
		must(db.ORM.Table("river_job").Where("args->>'taskId'=? AND kind='opengencanvas.image.reconcile.v1'", taskID).
			Count(&recoveryJobs).Error)
		if recoveryJobs != 1 {
			t.Fatal("repeated lookup queued duplicate jobs")
		}
	}
	// A style is prompt-only: freeze it in the same transaction without changing references.
	styled := in
	styled.Count, styled.RequestID, styled.Prompt = 1, id(), "  flowers on a table  "
	styled.Style = &generation.ImageStyleSelection{ID: style.ID, Revision: style.Revision}
	var styledBatch generation.ImageToolBatch
	must(json.Unmarshal(request("POST", path, styled, "owner", true, 201), &styledBatch))
	styledTask := waitTask(styledBatch.Tasks[0].ID, "succeeded")
	var sealed generation.Task
	must(db.ORM.First(&sealed, "id = ?", styledTask.ID).Error)
	var frozenStyle generation.ImageStyle
	must(json.Unmarshal([]byte(sealed.ImageStyleJSON), &frozenStyle))
	effective := strings.Replace(frozenStyle.PromptTemplate, "{prompt}", strings.TrimSpace(styled.Prompt), 1)
	if style.PromptTemplate != "" || styledTask.Style == nil || styledTask.Style.PromptTemplate != "" ||
		frozenStyle.PromptTemplate == "" {
		t.Fatal("public/private style boundary")
	}
	if styledTask.Style == nil || styledTask.Style.Revision != style.Revision ||
		styledTask.UserPrompt != strings.TrimSpace(
			styled.Prompt,
		) || styledTask.Prompt != strings.TrimSpace(styled.Prompt) ||
		len(styledTask.InputAssetIDs) != 1 || styledTask.InputAssetIDs[0] != asset.ID {
		t.Fatal("style or original inputs not frozen")
	}
	var wirePrompt bool
	modes.Range(func(_, value any) bool {
		if value == effective {
			wirePrompt = true
		}
		return true
	})
	if !wirePrompt {
		t.Fatal("style did not reach upstream")
	}
	postsBeforeReplay := submits.Load()
	must(json.Unmarshal(request("POST", path, styled, "owner", true, 201), &styledBatch))
	if styledBatch.Tasks[0].ID != styledTask.ID || submits.Load() != postsBeforeReplay {
		t.Fatal("styled request replay generated again")
	}
	styled.Style = &generation.ImageStyleSelection{ID: style.ID, Revision: "changed"}
	request("POST", path, styled, "owner", true, 409)
	if db.ORM.Model(&generation.Task{}).Where("id=?", styledTask.ID).Update("user_prompt", "tampered").Error == nil {
		t.Fatal("accepted style inputs were mutable")
	}
	var styledReuse generation.ImageToolReuse
	must(json.Unmarshal(request("GET", path+"/"+styledTask.ID+"/input?scopeId="+teamScope,
		nil, "viewer", false, 200), &styledReuse))
	if styledReuse.Task.UserPrompt != styledTask.UserPrompt || styledReuse.Task.Style == nil ||
		styledReuse.Task.Style.Revision != style.Revision || styledReuse.Count != 1 {
		t.Fatal("style reuse lost original subject or revision")
	}
	preview := in
	preview.Count, preview.RequestID, preview.ScopeID = 1, id(), scope.PersonalID("image-tool-owner")
	preview.Style = &generation.ImageStyleSelection{ID: style.ID, Revision: style.Revision}
	preview.InputAssetIDs = []string{}
	const previewPath = "/api/v1/admin/image-style-previews"
	request("POST", previewPath, preview, "", true, 401)
	request("POST", previewPath, preview, "owner", false, 403)
	request("POST", previewPath, preview, "viewer", true, 403)
	invalidPreview := preview
	invalidPreview.Count = 2
	request("POST", previewPath, invalidPreview, "owner", true, 400)
	invalidPreview = preview
	invalidPreview.ScopeID = teamScope
	request("POST", previewPath, invalidPreview, "owner", true, 400)
	beforePreview := counts()
	must(db.ORM.Exec(`CREATE FUNCTION preview_fixture_reject() RETURNS trigger LANGUAGE plpgsql
	 AS $$ BEGIN RAISE EXCEPTION 'fixture preview rollback'; END $$`).Error)
	must(db.ORM.Exec(`CREATE TRIGGER preview_fixture_rollback BEFORE INSERT ON image_style_preview_tasks
	 FOR EACH ROW EXECUTE FUNCTION preview_fixture_reject()`).Error)
	request("POST", previewPath, preview, "owner", true, 500)
	if counts() != beforePreview {
		t.Fatal("preview classification did not roll back atomically")
	}
	must(db.ORM.Exec("DROP TRIGGER preview_fixture_rollback ON image_style_preview_tasks").Error)
	var previewBatch generation.ImageToolBatch
	must(json.Unmarshal(request("POST", previewPath, preview, "owner", true, 201), &previewBatch))
	var previewReplay generation.ImageToolBatch
	must(json.Unmarshal(request("POST", previewPath, preview, "owner", true, 201), &previewReplay))
	if previewReplay.Tasks[0].ID != previewBatch.Tasks[0].ID {
		t.Fatal("preview replay created a new task")
	}
	request("POST", path, preview, "owner", true, 409)
	var previewMarkers int64
	must(db.ORM.Table("image_style_preview_tasks").Where("task_id=?", previewBatch.Tasks[0].ID).
		Count(&previewMarkers).Error)
	if previewMarkers != 1 {
		t.Fatal("preview missing classification")
	}
	deadline = time.Now().Add(20 * time.Second)
	var previewTask generation.Task
	for {
		must(json.Unmarshal(request("GET", path+"/"+previewBatch.Tasks[0].ID+"?scopeId="+preview.ScopeID,
			nil, "owner", false, 200), &previewTask))
		if previewTask.Status == "succeeded" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("preview archive timed out")
		}
		time.Sleep(50 * time.Millisecond)
	}
	personalHistory := string(request("GET", path+"?scopeId="+preview.ScopeID, nil, "owner", false, 200))
	if strings.Contains(personalHistory, previewTask.ID) {
		t.Fatal("system preview leaked into personal history")
	}
	if strings.Contains(string(request("GET", "/api/v1/media-assets?kind=image&scopeId="+preview.ScopeID,
		nil, "owner", false, 200)), previewTask.Result.ID) {
		t.Fatal("system preview leaked into media library")
	}
	if !strings.Contains(string(request("GET", path+"?scopeId="+teamScope, nil, "viewer", false, 200)), styledTask.ID) {
		t.Fatal("ordinary styled generation disappeared")
	}
	testImagePreviewBackfill(t, db, styledTask.ID, published.ID)
	setupEcommerceConfiguration(t, in, request, submits.Load)
	productInput := in
	productVersion := int64(1)
	productInput.ProductToolVersion = &productVersion
	testProductSetIntegration(t, db, productInput, request, id, waitTask)
	styleReference := upload(id(), teamScope, "owner", picture.Bytes(), 201)
	testProductToolsIntegration(t, db, productInput, styleReference.ID, request, id, waitTask)
	testProductHistoryIntegration(t, db, teamScope, request, id)
	testImageCreations(t, db, in, request, id, waitTask)
	testImageTemplateManagement(t, db, in, request, id, waitTask, router, tokens, picture.Bytes())
	serveImageToolFixture(t, router)
	testEcommerceConfigurationIntegration(t, db, modelService, productInput, request, id, submits.Load)
}

func serveImageToolFixture(t *testing.T, router http.Handler) {
	t.Helper()
	if addr := os.Getenv("IMAGE_TOOL_UI_ADDR"); addr != "" {
		if addr != "127.0.0.1:18191" {
			t.Fatal("loopback fixture only")
		}
		server := &http.Server{Addr: addr, Handler: router, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go func() { _ = server.ListenAndServe() }()
		t.Log("IMAGE_TOOL_UI_READY")
		timer := time.NewTimer(25 * time.Minute)
		defer timer.Stop()
		for {
			select {
			case <-timer.C:
				t.Fatal("UI fixture timed out")
			case <-time.After(time.Second):
				if _, err := os.Stat(os.Getenv("IMAGE_TOOL_UI_STOP")); err == nil {
					return
				}
			}
		}
	}
}

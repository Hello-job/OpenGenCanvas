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
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestPlatformPolicyStorageIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	reset := func() {
		db.ORM.Model(&platform.Setting{}).Where("key IN ?", []string{"runtime_policy", "storage"}).Updates(map[string]any{"value": "{}", "version": 1, "updated_by": nil})
	}
	reset()
	defer reset()
	password := "Platform fixture password 123!"
	hash, _ := auth.HashPassword(password)
	for _, role := range []string{"admin", "user", "other"} {
		actual := role
		if actual == "other" {
			actual = "user"
		}
		if e = db.ORM.Create(&auth.User{ID: "platform-test-" + role, Email: "platform-" + role + "@example.test", Role: actual, PasswordHash: hash}).Error; e != nil {
			t.Fatal(e)
		}
	}
	defer func() {
		reset()
		db.ORM.Where("actor_id = ?", "platform-test-admin").Delete(&platform.Audit{})
		db.ORM.Where("user_id IN ?", []string{"platform-test-user", "platform-test-other"}).Delete(&assets.Asset{})
		db.ORM.Where("user_id IN ?", []string{"platform-test-user", "platform-test-other"}).Delete(&generation.Task{})
		db.ORM.Where("owner_id IN ?", []string{"platform-test-user", "platform-test-other"}).Delete(&canvas.Summary{})
		db.ORM.Where("connection_id IN (?)", db.ORM.Model(&models.Connection{}).Select("id").Where("name = ?", "Platform fixture")).Delete(&models.Published{})
		db.ORM.Unscoped().Where("name = ?", "Platform fixture").Delete(&models.Connection{})
		db.ORM.Where("id IN ?", []string{"platform-test-admin", "platform-test-user", "platform-test-other"}).Delete(&auth.User{})
	}()
	publicURL := "http://127.0.0.1:3132"
	if os.Getenv("PLATFORM_UI_FIXTURE") != "" {
		publicURL = "http://127.0.0.1:3134"
	}
	accounts := auth.New(db.ORM, publicURL, nil)
	_, admin, _ := accounts.Login(ctx, "platform-admin@example.test", password)
	_, user, _ := accounts.Login(ctx, "platform-user@example.test", password)
	_, other, _ := accounts.Login(ctx, "platform-other@example.test", password)
	crypto, _ := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32)))
	root := t.TempDir()
	store, e := storage.New(db.ORM, crypto, root, "")
	if e != nil {
		t.Fatal(e)
	}
	policies := &platform.Service{DB: db.ORM}
	var logs imageLog
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	r := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	platformapi.Register(r, accounts, policies, store)
	canvases := canvas.New(db.ORM)
	canvasapi.Register(r, accounts, canvases)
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
			t.Fatalf("%s %s: got %d want %d: %s", method, path, out.Code, want, out.Body.String())
		}
		return out
	}
	policyPath := "/api/v1/admin/settings/runtime-policy"
	storagePath := "/api/v1/admin/settings/storage"
	for _, path := range []string{policyPath, storagePath} {
		request("GET", path, nil, "", false, 401)
		request("GET", path, nil, user, false, 403)
	}
	saved, e := policies.Get(ctx)
	if e != nil {
		t.Fatal(e)
	}
	request("PUT", policyPath, saved, user, true, 403)
	request("PUT", policyPath, saved, admin, false, 403)
	update := func(p platform.Policy) platform.PolicySetting {
		t.Helper()
		before, e := policies.Get(ctx)
		if e != nil {
			t.Fatal(e)
		}
		in := map[string]any{"version": before.Version, "policy": p}
		out := request("PUT", policyPath, in, admin, true, 200)
		var value platform.PolicySetting
		if e = json.Unmarshal(out.Body.Bytes(), &value); e != nil {
			t.Fatal(e)
		}
		return value
	}
	policy := platform.Defaults()
	policy.Resource.CanvasCount = 1
	policy.Resource.AgentImages, policy.Resource.AgentDocuments = 7, 6
	policy.Resource.AgentDocumentMB, policy.Resource.AgentDocumentsMB = 12, 30
	saved = update(policy)
	if value, err := policies.Get(ctx); err != nil || value.Policy.Resource != policy.Resource {
		t.Fatal("attachment policy did not persist", value, err)
	}
	for _, mutate := range []func(*platform.ResourcePolicy){
		func(r *platform.ResourcePolicy) { r.AgentImages = 33 },
		func(r *platform.ResourcePolicy) { r.AgentDocuments = 0 },
		func(r *platform.ResourcePolicy) { r.AgentDocumentMB = 21 },
		func(r *platform.ResourcePolicy) { r.AgentDocumentsMB = r.AgentDocumentMB - 1 },
	} {
		bad := policy
		mutate(&bad.Resource)
		request("PUT", policyPath, map[string]any{"version": saved.Version, "policy": bad}, admin, true, 400)
	}
	request("PUT", policyPath, map[string]any{"version": saved.Version - 1, "policy": policy}, admin, true, 409)
	invalid := policy
	invalid.Resource.UploadImageMB = 31
	request("PUT", policyPath, map[string]any{"version": saved.Version, "policy": invalid}, admin, true, 400)
	// The configuration and its audit record must both roll back on an audit failure.
	if e = db.ORM.Callback().Create().Before("gorm:create").Register("platform-test-audit-failure", func(tx *gorm.DB) {
		if tx.Statement.Table == "platform_setting_audits" {
			tx.AddError(errors.New("injected audit failure"))
		}
	}); e != nil {
		t.Fatal(e)
	}
	request("PUT", policyPath, map[string]any{"version": saved.Version, "policy": policy}, admin, true, 500)
	db.ORM.Callback().Create().Remove("platform-test-audit-failure")
	after, e := policies.Get(ctx)
	if e != nil || after.Version != saved.Version {
		t.Fatal("failed write advanced configuration", e)
	}
	// Two concurrent administrators using one version produce exactly one commit.
	var commits atomic.Int32
	var conflicts atomic.Int32
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, e := policies.Update(ctx, "platform-test-admin", saved)
			if e == nil {
				commits.Add(1)
			} else if errors.Is(e, platform.ErrConflict) {
				conflicts.Add(1)
			} else {
				t.Error(e)
			}
		}()
	}
	wg.Wait()
	if commits.Load() != 1 || conflicts.Load() != 1 {
		t.Fatal("configuration CAS failed")
	}
	local := request("GET", storagePath, nil, admin, false, 200)
	var storageSaved storage.Setting
	json.Unmarshal(local.Body.Bytes(), &storageSaved)
	cloudInput := storage.UpdateInput{Version: storageSaved.Version,
		Config: storage.Config{Provider: "oss", Region: "cn-hangzhou",
			Bucket: "opengencanvas-fixture", PathPrefix: "opengencanvas",
			TransferTimeoutSeconds: 120,
			AccessKeyID:            "private-access-id", AccessKeySecret: "private-access-secret"}}
	bad := cloudInput
	bad.Provider = "s3"
	request("PUT", storagePath, bad, admin, true, 400)
	response := request("PUT", storagePath, cloudInput, admin, true, 200)
	json.Unmarshal(response.Body.Bytes(), &storageSaved)
	if strings.Contains(response.Body.String(), cloudInput.AccessKeyID) || strings.Contains(response.Body.String(), cloudInput.AccessKeySecret) || storageSaved.LastTestOK {
		t.Fatal("credentials leaked or save reported a passed test")
	}
	var profiles []storage.Profile
	if e = db.ORM.Find(&profiles).Error; e != nil {
		t.Fatal(e)
	}
	var decrypted storage.Config
	var profileID string
	for _, profile := range profiles {
		var cfg storage.Config
		if crypto.OpenExecution("storage-profile:"+profile.ID, profile.EncryptedConfig, &cfg) == nil && cfg.AccessKeyID == cloudInput.AccessKeyID {
			decrypted = cfg
			profileID = profile.ID
			if bytes.Contains(profile.EncryptedConfig, []byte(cfg.AccessKeySecret)) {
				t.Fatal("plaintext cloud credential")
			}
		}
	}
	if profileID == "" || decrypted.AccessKeySecret != cloudInput.AccessKeySecret {
		t.Fatal("encrypted profile missing")
	}
	cloudInput.Version = storageSaved.Version
	cloudInput.AccessKeyID = ""
	cloudInput.AccessKeySecret = ""
	response = request("PUT", storagePath, cloudInput, admin, true, 200)
	json.Unmarshal(response.Body.Bytes(), &storageSaved)
	if !storageSaved.HasAccessKeyID || !storageSaved.HasAccessKeySecret {
		t.Fatal("blank credentials did not retain saved values")
	}
	bad = cloudInput
	bad.Version = storageSaved.Version
	bad.Provider = "cos"
	bad.Region = "ap-guangzhou"
	bad.Bucket = "fixture-123456789"
	request("PUT", storagePath, bad, admin, true, 400)
	request("POST", storagePath+"/test", map[string]any{"version": 1}, admin, true, 409)
	localInput := storage.UpdateInput{Version: storageSaved.Version, Config: storage.Config{Provider: "local"}}
	response = request("PUT", storagePath, localInput, admin, true, 200)
	json.Unmarshal(response.Body.Bytes(), &storageSaved)
	response = request("POST", storagePath+"/test", map[string]any{"version": storageSaved.Version}, admin, true, 200)
	json.Unmarshal(response.Body.Bytes(), &storageSaved)
	if !storageSaved.LastTestOK {
		t.Fatal("local read/write/delete test failed")
	}
	entries, _ := os.ReadDir(root)
	if len(entries) != 0 {
		t.Fatal("connection test left a file")
	}
	// Canvas limits and accepted request receipts are consumed in the real business path.
	cid := "fa000000-0000-4000-8000-000000000001"
	sid := "fa000000-0000-4000-8000-000000000002"
	first, e := canvases.Create(ctx, "platform-test-user", cid, "policy canvas")
	if e != nil {
		t.Fatal(e)
	}
	again, e := canvases.Create(ctx, "platform-test-user", cid, "different retry")
	if e != nil || again.ID != first.ID {
		t.Fatal("canvas retry charged quota")
	}
	if _, e = canvases.Create(ctx, "platform-test-user", "fa000000-0000-4000-8000-000000000003", "over quota"); !errors.Is(e, platform.ErrQuota) {
		t.Fatal("canvas quota unused", e)
	}
	lease, e := canvases.Claim(ctx, "platform-test-user", cid, canvas.LeaseInput{SessionID: sid})
	if e != nil {
		t.Fatal(e)
	}
	var pic bytes.Buffer
	png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 8, 8)))
	policy.Resource.AssetCount = 1
	policy.Resource.StoredFileMB = 1
	policy.Resource.DailyUploadMB = 1
	policy.Request.UploadPerMinute = 1
	update(policy)
	uploads := &assets.Service{DB: db.ORM, Storage: store, Canvases: canvases}
	input := assets.UploadInput{RequestID: "fa000000-0000-4000-8000-000000000004", CanvasID: cid, CanvasRevision: 0, SessionID: sid, LeaseGeneration: lease.Generation}
	asset, e := uploads.UploadImage(ctx, "platform-test-user", input, pic.Bytes())
	if e != nil {
		t.Fatal(e)
	}
	if _, e = uploads.UploadImage(ctx, "platform-test-user", input, pic.Bytes()); e != nil {
		t.Fatal("upload retry charged rate/quota", e)
	}
	input.RequestID = "fa000000-0000-4000-8000-000000000005"
	if _, e = uploads.UploadImage(ctx, "platform-test-user", input, pic.Bytes()); !errors.Is(e, platform.ErrRate) {
		t.Fatal("upload frequency unused", e)
	}
	policy.Request.UploadPerMinute = 60
	update(policy)
	if _, e = uploads.UploadImage(ctx, "platform-test-user", input, pic.Bytes()); !errors.Is(e, platform.ErrQuota) {
		t.Fatal("asset quota unused", e)
	}
	if _, e = uploads.UploadImage(ctx, "platform-test-other", input, pic.Bytes()); e == nil {
		t.Fatal("foreign canvas upload accepted")
	}
	if asset.StorageBackend != "local" || asset.StorageProfileID != nil {
		t.Fatal("local upload metadata invalid")
	}
	// Daily and total byte quotas count committed assets and roll back rejected usage.
	bytePolicy := policy
	bytePolicy.Resource.AssetCount = 0
	bytePolicy.Resource.StoredFileMB = 0
	bytePolicy.Resource.DailyUploadMB = 1
	e = db.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, "platform-test-user"); e != nil {
			return e
		}
		return platform.Upload(tx, "platform-test-user", bytePolicy, 1024*1024)
	})
	if !errors.Is(e, platform.ErrQuota) {
		t.Fatal("daily upload byte quota unused", e)
	}
	bytePolicy.Resource.DailyUploadMB = 0
	bytePolicy.Resource.StoredFileMB = 1
	e = db.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, "platform-test-user"); e != nil {
			return e
		}
		return platform.Upload(tx, "platform-test-user", bytePolicy, 1024*1024)
	})
	if !errors.Is(e, platform.ErrQuota) {
		t.Fatal("stored byte quota unused", e)
	}
	bytePolicy.Resource.StoredFileMB = 0
	bytePolicy.Resource.UploadImageMB = 1
	update(bytePolicy)
	var large bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.NoCompression}
	encoder.Encode(&large, image.NewRGBA(image.Rect(0, 0, 600, 600)))
	if _, e = uploads.UploadImage(ctx, "platform-test-user", input, large.Bytes()); !errors.Is(e, platform.ErrQuota) {
		t.Fatal("single upload byte limit unused", e)
	}
	// Save rate limits are applied after the idempotent receipt lookup.
	bytePolicy.Request.CanvasSavePerMinute = 1
	update(bytePolicy)
	batch := canvas.Batch{Access: canvas.Access{SessionID: sid, Generation: lease.Generation}, RequestID: "fa000000-0000-4000-8000-000000000011"}
	result, e := canvases.Save(ctx, "platform-test-user", cid, batch)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = canvases.Save(ctx, "platform-test-user", cid, batch); e != nil {
		t.Fatal("save receipt charged rate", e)
	}
	batch.RequestID = "fa000000-0000-4000-8000-000000000012"
	batch.BaseRevision = result.Canvas.Revision
	if _, e = canvases.Save(ctx, "platform-test-user", cid, batch); !errors.Is(e, platform.ErrRate) {
		t.Fatal("canvas save frequency unused", e)
	}
	// Reserve storage before enqueue. A rejected request cannot leave a task or River job.
	conn, e := crypto.SaveConnection(ctx, "", models.ConnectionInput{Name: "Platform fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "provider-fixture-key", Enabled: imagePtr(true)})
	if e != nil {
		t.Fatal(e)
	}
	model, e := crypto.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, TemplateID: "apimart:seedream-4.5", Enabled: imagePtr(true)})
	if e != nil {
		t.Fatal(e)
	}
	var submits atomic.Int32
	upstream := &apimart.Client{HTTP: &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		body := ""
		if req.URL.Host == "media.example.com" {
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(pic.Bytes()))}, nil
		}
		if strings.HasSuffix(req.URL.Path, "/images/generations") {
			submits.Add(1)
			body = `{"code":200,"data":[{"task_id":"policy-fixture","status":"submitted"}]}`
		} else {
			body = `{"code":200,"data":{"id":"policy-fixture","status":"completed","result":{"images":[{"url":["https://media.example.com/output.png"]}]}}}`
		}
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
	})}}
	media := generation.New(db, crypto, upstream, store)
	queue, e := jobs.New(db, logger, media.Register)
	if e != nil {
		t.Fatal(e)
	}
	media.Queue = queue
	mediaapi.Register(r, accounts, media)
	policy.Resource.GeneratedImageMB = 1
	update(policy)
	catalog, err := crypto.Public(ctx)
	if err != nil {
		t.Fatal(err)
	}
	revision := ""
	for _, entry := range catalog {
		if entry.ID == model.ID {
			revision = entry.Revision
		}
	}
	taskInput := generation.Input{RequestID: "fa000000-0000-4000-8000-000000000006", NodeID: "fa000000-0000-4000-8000-000000000007", ModelID: model.ID, TemplateRevision: revision, Prompt: "fixture", Parameters: map[string]any{"ratio": "16:9", "resolution": "2K"}}
	task, e := media.Create(ctx, "platform-test-other", taskInput)
	if e != nil {
		t.Fatal(e)
	}
	duplicate, e := media.Create(ctx, "platform-test-other", taskInput)
	if e != nil || duplicate.ID != task.ID {
		t.Fatal("task idempotency failed")
	}
	var count int64
	db.ORM.Model(&platform.Reservation{}).Where("task_id = ?", task.ID).Count(&count)
	if count != 1 {
		t.Fatal("generation reservation missing")
	}
	taskInput.RequestID = "fa000000-0000-4000-8000-000000000008"
	if _, e = media.Create(ctx, "platform-test-other", taskInput); !errors.Is(e, platform.ErrQuota) {
		t.Fatal("reserved capacity not enforced", e)
	}
	db.ORM.Model(&generation.Task{}).Where("user_id = ?", "platform-test-other").Count(&count)
	if count != 1 {
		t.Fatal("quota failure committed task")
	}
	// Switching the active store and budget does not rewrite an accepted task's snapshot.
	var frozen struct{ Policy platform.Policy }
	if e = crypto.OpenExecution(task.ID, task.EncryptedRuntime, &frozen); e != nil || frozen.Policy.Resource.GeneratedImageMB != 1 {
		t.Fatal("task budget not frozen", e)
	}
	policy.Resource.GeneratedImageMB = 2
	policy.Resource.StoredFileMB = 0
	update(policy)
	cloudInput.Version = storageSaved.Version
	cloudInput.AccessKeyID = "private-access-id"
	cloudInput.AccessKeySecret = "private-access-secret"
	request("PUT", storagePath, cloudInput, admin, true, 200)
	worker := &generation.Worker{Service: media}
	for range 3 {
		_ = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	final, e := media.Get(ctx, "platform-test-other", task.ID)
	if e != nil || final.Status != "succeeded" || submits.Load() != 1 {
		t.Fatal("accepted task did not archive once", final.Status, e, submits.Load())
	}
	db.ORM.Model(&platform.Reservation{}).Where("task_id = ?", task.ID).Count(&count)
	if count != 0 {
		t.Fatal("completed reservation retained")
	}
	request("GET", "/api/v1/image-assets/"+task.ID, nil, user, false, 404)
	out := request("GET", "/api/v1/image-assets/"+task.ID, nil, other, false, 200)
	if !bytes.Equal(out.Body.Bytes(), pic.Bytes()) {
		t.Fatal("historical local image unreadable after storage switch")
	}
	// Trigger a River insert failure in this isolated DB, proving the business write and reservation roll back together.
	policy.Resource.AssetCount = 0
	update(policy)
	if e = db.ORM.Exec(`CREATE FUNCTION platform_test_reject_job() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected river failure'; END $$`).Error; e != nil {
		t.Fatal(e)
	}
	if e = db.ORM.Exec(`CREATE TRIGGER platform_test_reject_job BEFORE INSERT ON river_job FOR EACH ROW EXECUTE FUNCTION platform_test_reject_job()`).Error; e != nil {
		t.Fatal(e)
	}
	_, enqueueErr := media.Create(ctx, "platform-test-other", taskInput)
	db.ORM.Exec("DROP TRIGGER platform_test_reject_job ON river_job")
	db.ORM.Exec("DROP FUNCTION platform_test_reject_job()")
	if enqueueErr == nil {
		t.Fatal("injected enqueue failure ignored")
	}
	db.ORM.Model(&generation.Task{}).Where("user_id = ?", "platform-test-other").Count(&count)
	if count != 1 {
		t.Fatal("failed enqueue committed a task")
	}
	db.ORM.Model(&platform.Reservation{}).Where("user_id = ?", "platform-test-other").Count(&count)
	if count != 0 {
		t.Fatal("failed enqueue leaked reservation")
	}
	// An accepted but expired queued task fails without any new provider POST.
	policy.Task.QueueTimeoutMinutes = 1
	policy.Task.ActiveMedia = 1
	update(policy)
	taskInput.RequestID = "fa000000-0000-4000-8000-000000000009"
	expired, e := media.Create(ctx, "platform-test-other", taskInput)
	if e != nil {
		t.Fatal(e)
	}
	if expired.StorageProfileID == nil {
		t.Fatal("new task did not bind the active cloud profile")
	}
	taskInput.RequestID = "fa000000-0000-4000-8000-000000000010"
	if _, e = media.Create(ctx, "platform-test-other", taskInput); !errors.Is(e, generation.ErrBusy) {
		t.Fatal("active media limit unused", e)
	}
	db.ORM.Model(&generation.Task{}).Where("id = ?", expired.ID).Update("created_at", time.Now().Add(-2*time.Minute))
	if e = worker.Work(ctx, &river.Job[generation.Args]{Args: generation.Args{TaskID: expired.ID}}); e != nil {
		t.Fatal(e)
	}
	expired, e = media.Get(ctx, "platform-test-other", expired.ID)
	if e != nil || expired.Status != "failed" || expired.ErrorCode != "generation_timeout" || submits.Load() != 1 {
		t.Fatal("expired queue budget unused", e)
	}
	db.ORM.Model(&platform.Reservation{}).Where("task_id = ?", expired.ID).Count(&count)
	if count != 0 {
		t.Fatal("expired task retained reservation")
	}
	// Shared circuit state blocks only future creation calls and recovers after expiry.
	circuit := policy.Request
	circuit.CircuitFailures = 2
	if e = platform.RecordCircuit(ctx, db.ORM, conn.ID, circuit, true); e != nil {
		t.Fatal(e)
	}
	if e = platform.RecordCircuit(ctx, db.ORM, conn.ID, circuit, true); e != nil {
		t.Fatal(e)
	}
	if e = platform.CheckCircuit(db.ORM, conn.ID, circuit); !errors.Is(e, platform.ErrCircuit) {
		t.Fatal("circuit threshold unused", e)
	}
	db.ORM.Model(&platform.Circuit{}).Where("connection_id = ?", conn.ID).Update("open_until", time.Now().Add(-time.Second))
	if e = platform.CheckCircuit(db.ORM, conn.ID, circuit); e != nil {
		t.Fatal("expired circuit did not reopen", e)
	}
	if e = platform.RecordCircuit(ctx, db.ORM, conn.ID, circuit, false); e != nil {
		t.Fatal(e)
	}
	var mediaModel models.PublicModel
	for _, entry := range catalog {
		if entry.ID == model.ID {
			mediaModel = entry
		}
	}
	verifyAgentRuntimePolicy(t, db, crypto, policies, media, mediaModel)
	if strings.Contains(logs.String(), "private-access") || strings.Contains(logs.String(), "provider-fixture-key") {
		t.Fatal("credential in application logs")
	}
	if os.Getenv("PLATFORM_UI_FIXTURE") != "" {
		reset()
		db.ORM.Where("setting_key IN ?", []string{"runtime_policy", "storage"}).Delete(&platform.Audit{})
		registerModelRoutes(r, accounts, crypto)
		servePlatformUIFixture(t, r)
	}
}

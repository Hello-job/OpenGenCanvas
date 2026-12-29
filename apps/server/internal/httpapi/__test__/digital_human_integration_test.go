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
	"testing"
	"time"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	toolsapi "opengencanvas.local/server/internal/httpapi/tools"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

const avatarBase = "/api/v1/tools/digital-human"
const avatarTestOrigin = "http://127.0.0.1:3074"
const avatarTestKey = "digital-human-provider-fixture"

type avatarProviderFixture struct {
	video []byte
	sync.Mutex
	submissions []map[string]string
}

func (p *avatarProviderFixture) RoundTrip(req *http.Request) (*http.Response, error) {
	response := func(body io.Reader) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(body)}, nil
	}
	if req.Method == http.MethodGet && req.URL.String() == "https://cdn.example.com/avatar.mp4" &&
		req.Header.Get("Authorization") == "" {
		return response(bytes.NewReader(p.video))
	}
	if req.URL.Host != "api.vidu.cn" || req.Header.Get("Authorization") != "Token "+avatarTestKey {
		return nil, fmt.Errorf("unexpected avatar fixture destination or authorization")
	}
	if req.Method == http.MethodPost && req.URL.Path == "/ent/s_avatar/offline" {
		var fields map[string]string
		if err := json.NewDecoder(req.Body).Decode(&fields); err != nil {
			return nil, err
		}
		p.Lock()
		defer p.Unlock()
		p.submissions = append(p.submissions, fields)
		return response(strings.NewReader(fmt.Sprintf(`{"task_id":"%d"}`, len(p.submissions))))
	}
	path := strings.Split(strings.Trim(req.URL.Path, "/"), "/")
	if req.Method == http.MethodGet && len(path) == 5 && strings.Join(path[:3], "/") == "ent/v2/tasks" &&
		path[4] == "creations" {
		result := fmt.Sprintf(`{"id":%q,"type":"offline_avatar","model":"vidus2","state":"success",`+
			`"progress":100,"credits":5,"duration":5,"creations":[{"url":"https://cdn.example.com/unmarked.mp4",`+
			`"watermarked_url":"https://cdn.example.com/avatar.mp4"}]}`, path[3])
		return response(strings.NewReader(result))
	}
	return nil, fmt.Errorf("unexpected avatar fixture request %s %s", req.Method, req.URL.Path)
}

func avatarResponse[T any](t *testing.T, data []byte) T {
	t.Helper()
	var value T
	mustProvider(t, json.Unmarshal(data, &value))
	return value
}

func TestDigitalHumanIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated PostgreSQL required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	mustProvider(t, err)
	defer db.Close()
	mustProvider(t, database.Migrate(ctx, db))
	video, err := os.ReadFile("../../storage/testdata/sample.mp4")
	mustProvider(t, err)
	provider := &avatarProviderFixture{video: video}
	client := &apimart.Client{HTTP: &http.Client{Transport: provider}}
	modelService, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{2}, 32)))
	mustProvider(t, err)
	store, err := storage.NewLocal(t.TempDir())
	mustProvider(t, err)
	media := generation.New(db, modelService, client, store)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	queue, err := jobs.New(db, logger, media.Register)
	mustProvider(t, err)
	media.Queue = queue
	accounts := auth.New(db.ORM, avatarTestOrigin, nil)
	media.Canvases = canvas.New(db.ORM)
	router := httpapi.New(func(ctx context.Context) error { return database.Ready(ctx, db) }, logger, accounts)
	mediaapi.Register(router, accounts, media)
	toolsapi.Register(router, accounts, media)
	registerModelRoutes(router, accounts, modelService)
	creditsapi.Register(router, accounts, modelService, client, store)
	platformapi.Register(router, accounts, &platform.Service{DB: db.ORM}, store)
	canvasapi.Register(router, accounts, media.Canvases)

	password := os.Getenv("AVATAR_FIXTURE_PASSWORD")
	if password == "" {
		password = "Digital human local test 123!"
	}
	hash, err := auth.HashPassword(password)
	mustProvider(t, err)
	tokens := map[string]string{}
	for _, role := range []string{"admin", "user"} {
		user := auth.User{
			ID: "avatar-" + role, Role: role, Email: "avatar-" + role + "@example.test", PasswordHash: hash,
		}
		mustProvider(t, db.ORM.Create(&user).Error)
		mustProvider(t, scope.EnsurePersonal(db.ORM, user.ID))
		_, tokens[role], err = accounts.Login(ctx, user.Email, password)
		mustProvider(t, err)
	}
	perform := func(req *http.Request, actor string, want int) []byte {
		t.Helper()
		req.Header.Set("Origin", avatarTestOrigin)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s returned %d, want %d: %s", req.Method, req.URL.Path, out.Code, want, out.Body.String())
		}
		return out.Body.Bytes()
	}
	request := func(method, path string, body any, role string, want int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(mustJSON(body)))
		req.Header.Set("Content-Type", "application/json")
		return perform(req, role, want)
	}
	request("GET", avatarBase+"/options", nil, "", 401)
	config := models.ConnectionInput{
		Name: "Vidu fixture", Provider: "vidu", APIKey: avatarTestKey, Enabled: imagePtr(true),
	}
	created := request("POST", "/api/v1/admin/connections", config, "admin", 200)
	connection := avatarResponse[models.Connection](t, created)
	published := avatarResponse[models.Published](t, request("POST", "/api/v1/admin/models", models.ModelInput{
		ConnectionID: connection.ID, TemplateID: "vidu:s2-avatar", Enabled: imagePtr(true),
	}, "admin", 200))
	var options struct {
		Models []models.PublicModel
		Voices []models.DigitalHumanVoice
	}
	mustProvider(t, json.Unmarshal(request("GET", avatarBase+"/options", nil, "user", 200), &options))
	if len(options.Models) != 1 || options.Models[0].ID != published.ID || len(options.Voices) == 0 {
		t.Fatal("missing published digital human model or voices")
	}
	var portrait bytes.Buffer
	mustProvider(t, png.Encode(&portrait, image.NewRGBA(image.Rect(0, 0, 320, 320))))
	audio, err := os.ReadFile("../../storage/testdata/sample.mp3")
	mustProvider(t, err)
	seq := 0
	id := func() string { seq++; return fmt.Sprintf("a5be1300-0000-4000-8000-%012d", seq) }
	upload := func(path, filename, actor, requestID string, data []byte, want int) generation.Asset {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		mustProvider(t, form.WriteField("input", mustJSON(map[string]string{
			"scopeId": scope.PersonalID("avatar-" + actor), "requestId": requestID,
		})))
		file, err := form.CreateFormFile("file", filename)
		mustProvider(t, err)
		_, err = file.Write(data)
		mustProvider(t, err)
		mustProvider(t, form.Close())
		req := httptest.NewRequest("POST", path, &body)
		req.Header.Set("Content-Type", form.FormDataContentType())
		raw := perform(req, actor, want)
		if want != 201 {
			return generation.Asset{}
		}
		return avatarResponse[generation.Asset](t, raw)
	}
	const portraitPath = "/api/v1/tools/image-generator/references"
	portraitID := upload(portraitPath, "portrait.png", "user", id(), portrait.Bytes(), 201).ID
	audioRequest := id()
	audioID := upload(avatarBase+"/audio", "voice.mp3", "user", audioRequest, audio, 201).ID
	if upload(avatarBase+"/audio", "voice.mp3", "user", audioRequest, audio, 201).ID != audioID {
		t.Fatal("audio upload replay created a different asset")
	}
	upload(avatarBase+"/audio", "invalid.mp3", "user", id(), portrait.Bytes(), 400)
	foreignImage := upload(portraitPath, "portrait.png", "admin", id(), portrait.Bytes(), 201).ID
	foreignAudio := upload(avatarBase+"/audio", "voice.mp3", "admin", id(), audio, 201).ID
	model := options.Models[0]
	pricing := credits.PriceInput{
		TemplateRevision: model.Revision, Rules: []credits.Rule{{Unit: "request", Rate: "1200"}},
	}
	pricePath := "/api/v1/admin/credits/prices/" + model.ID
	price := avatarResponse[credits.Price](t, request("PUT", pricePath, pricing, "admin", 200))

	speech := generation.DigitalHumanSpeech{Text: "欢迎光临", Voice: options.Voices[0].ID, Motion: "向镜头挥手"}
	input := generation.DigitalHumanInput{
		ScopeID: scope.PersonalID("avatar-user"), RequestID: id(), ImageAssetID: portraitID,
		ModelID: published.ID, TemplateRevision: model.Revision, Parameters: map[string]any{"resolution": "540p"},
		DigitalHumanSpeech: speech,
	}
	submit := func(in generation.DigitalHumanInput, want int) []byte {
		t.Helper()
		return request("POST", avatarBase+"/tasks", in, "user", want)
	}
	invalid := input
	invalid.ImageAssetID = foreignImage
	submit(invalid, 400)
	invalid = input
	invalid.AudioAssetID = audioID
	submit(invalid, 400)
	invalid.DigitalHumanSpeech = generation.DigitalHumanSpeech{AudioAssetID: foreignAudio}
	submit(invalid, 400)
	invalid = input
	invalid.Voice = "unpublished-fixture-voice"
	submit(invalid, 400)
	query := "?scopeId=" + input.ScopeID
	var tasks []generation.Task
	for _, entry := range []generation.DigitalHumanSpeech{speech, {AudioAssetID: audioID}} {
		input.DigitalHumanSpeech = entry
		input.RequestID = id()
		task := avatarResponse[generation.Task](t, submit(input, 201))
		replay := avatarResponse[generation.Task](t, submit(input, 201))
		recoveryPath := avatarBase + "/requests/" + input.RequestID + query
		recovered := avatarResponse[generation.Task](t, request("GET", recoveryPath, nil, "user", 200))
		if task.ID != replay.ID || replay.ID != recovered.ID || recovered.DigitalHuman == nil ||
			*recovered.DigitalHuman != entry ||
			task.Source != generation.DigitalHumanSource || task.CanvasID != nil {
			t.Fatal("request replay or frozen avatar input mismatch")
		}
		request("GET", recoveryPath, nil, "admin", 404)
		request("GET", avatarBase+"/tasks/"+task.ID+"?scopeId=personal:avatar-admin", nil, "user", 404)
		input.Motion += "冲突"
		submit(input, 409)
		tasks = append(tasks, task)
	}
	history := avatarResponse[generation.ImageToolPage](t, request("GET", avatarBase+"/tasks"+query, nil, "user", 200))
	ordinaryRaw := request("GET", "/api/v1/tools/video-generator/tasks"+query, nil, "user", 200)
	ordinary := avatarResponse[generation.ImageToolPage](t, ordinaryRaw)
	var count int64
	mustProvider(t, db.ORM.Table("river_job").Where("kind=?", generation.Args{}.Kind()).Count(&count).Error)
	if len(history.Tasks) != 2 || len(ordinary.Tasks) != 0 || count != 2 || len(provider.submissions) != 0 {
		t.Fatal("incorrect tool history, enqueue count or premature upstream submission")
	}
	// Changing the published rate must not reprice either already queued task.
	pricing.Version = price.Version
	pricing.Rules[0].Rate = "6000"
	request("PUT", pricePath, pricing, "admin", 200)
	mustProvider(t, queue.Start(ctx))
	defer queue.StopAndCancel(ctx)
	for _, task := range tasks {
		taskPath := avatarBase + "/tasks/" + task.ID + query
		deadline := time.Now().Add(45 * time.Second)
		for {
			task = avatarResponse[generation.Task](t, request("GET", taskPath, nil, "user", 200))
			if task.Status == "succeeded" {
				break
			}
			if task.Status == "failed" || task.Status == "uncertain" || time.Now().After(deadline) {
				t.Fatalf("avatar worker stopped at %s (%s)", task.Status, task.ErrorCode)
			}
			time.Sleep(200 * time.Millisecond)
		}
		if task.Result == nil || task.Result.ContentType != "video/mp4" ||
			!bytes.Equal(request("GET", task.Result.URL, nil, "user", 200), video) {
			t.Fatal("digital human result was not archived and readable")
		}
		request("GET", task.Result.URL, nil, "admin", 404)
		var charge credits.ExecutionCharge
		mustProvider(t, db.ORM.First(&charge, "business_id=?", "media:"+task.ID).Error)
		var bill metering.Receipt
		// Keep the accepted 1.200-credit charge after a later price change.
		if charge.Amount == nil || *charge.Amount != 1200 || charge.PriceRevisionID == nil ||
			*charge.PriceRevisionID != price.ID {
			t.Fatal("accepted avatar task lost its request-price snapshot")
		}
		if charge.SupplierBillJSON == nil {
			t.Fatal("supplier bill missing")
		}
		mustProvider(t, json.Unmarshal([]byte(*charge.SupplierBillJSON), &bill))
		if bill.Currency != "VIDU_CREDIT" || bill.Amount != "5" || bill.DurationSeconds != 5 {
			t.Fatal("Vidu supplier bill mismatch")
		}
	}
	provider.Lock()
	results := append([]map[string]string(nil), provider.submissions...)
	provider.Unlock()
	if len(results) != 2 {
		t.Fatalf("expected two accepted upstream submissions, got %d", len(results))
	}
	expectedPortrait := "data:image/png;base64," + base64.StdEncoding.EncodeToString(portrait.Bytes())
	for _, fields := range results {
		if fields["image"] != expectedPortrait || fields["resolution"] != "540p" {
			t.Fatal("provider received wrong portrait or resolution")
		}
	}
	if results[0]["audio"] != "" {
		results[0], results[1] = results[1], results[0]
	}
	expectedAudio := "data:audio/mpeg;base64," + base64.StdEncoding.EncodeToString(audio)
	if results[0]["voice"] != speech.Voice || results[0]["text"] != speech.Text ||
		!strings.Contains(results[0]["timeline"], speech.Motion) || results[1]["audio"] != expectedAudio ||
		results[1]["text"] != "" || results[1]["voice"] != "" {
		t.Fatal("speech/voice and audio input modes did not reach provider intact")
	}
	if os.Getenv("PLATFORM_UI_FIXTURE") != "" {
		servePlatformUIFixture(t, router)
	}
}

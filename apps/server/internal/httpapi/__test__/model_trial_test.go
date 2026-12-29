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
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func TestAdminModelTrialIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	mustProvider(t, err)
	defer db.Close()
	mustProvider(t, database.Migrate(ctx, db))
	accounts := auth.New(db.ORM, "http://127.0.0.1:3043", nil)
	accounts.AdminPublicURL = "http://127.0.0.1:3044"
	const pass = "Trial browser fixture 23!"
	hashed, err := auth.HashPassword(pass)
	mustProvider(t, err)
	tokens := map[string]string{}
	for _, role := range []string{"admin", "user"} {
		actor := auth.User{ID: "trial-" + role, Email: "trial-" + role + "@example.test",
			PasswordHash: hashed, Role: role}
		mustProvider(t, db.ORM.Create(&actor).Error)
		mustProvider(t, scope.EnsurePersonal(db.ORM, actor.ID))
		_, token, err := accounts.Login(ctx, actor.Email, pass)
		mustProvider(t, err)
		tokens[role] = token
	}
	modelsSvc, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{35}, 32)))
	mustProvider(t, err)
	var posts atomic.Int32
	upstream := trialTransport(t, &posts)
	store, err := storage.NewLocal(t.TempDir())
	mustProvider(t, err)
	media := generation.New(db, modelsSvc, upstream, store)
	s := &agent.Service{DB: db, Models: modelsSvc, Media: media, Client: upstream.HTTP}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	q, err := jobs.NewWithQueues(db, logger, jobs.Registration{Queue: "images", Register: media.Register},
		jobs.Registration{Queue: "agents", Register: s.Register})
	mustProvider(t, err)
	s.Queue, media.Queue = q, q
	mustProvider(t, q.Start(ctx))
	defer q.StopAndCancel(ctx)
	router := httpapi.New(func(ctx context.Context) error { return database.Ready(ctx, db) }, logger, accounts)
	registerModelRoutes(router, accounts, modelsSvc)
	creditsapi.Register(router, accounts, modelsSvc, upstream, store)
	platformapi.Register(router, accounts, &platform.Service{DB: db.ORM}, store)
	mediaapi.Register(router, accounts, media)
	agentapi.Register(router, accounts, s)
	call := func(method, path, role string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		data, err := json.Marshal(body)
		mustProvider(t, err)
		req := httptest.NewRequest(method, path, bytes.NewReader(data))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[role]})
		req.Header.Set("Origin", accounts.AdminPublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if want == 200 && w.Code == 409 {
			w = approveTestSubmission(t, router, req, data, w)
		}
		if w.Code != want || strings.Contains(w.Body.String(), fixtureDirectoryKey) {
			t.Fatalf("%s %s got %d want %d (%s)", method, path, w.Code, want,
				strings.ReplaceAll(w.Body.String(), fixtureDirectoryKey, "***"))
		}
		return w
	}
	wallet := url.PathEscape(scope.PersonalID("trial-admin"))
	var overview credits.Overview
	decodeBillingResponse(t, call("GET", "/api/v1/scopes/"+wallet+"/credits", "admin", nil, 200), &overview)
	call("POST", "/api/v1/admin/credits/scopes/"+wallet+"/adjustments", "admin", credits.Mutation{
		RequestID: "af45b460-5359-47e5-99b4-b176fb5d18aa", Version: overview.Version,
		Amount: "50000000", Reason: "fixture"}, 200)
	t.Run("published", func(t *testing.T) { seedTrialModels(t, call, &posts) })
	t.Run("draft", func(t *testing.T) {
		assetID := "bebc7081-5f4a-48ac-b1e8-000000001199"
		var pixels bytes.Buffer
		mustProvider(t, png.Encode(&pixels, image.NewRGBA(image.Rect(0, 0, 16, 16))))
		info, err := store.Put(assetID, pixels.Bytes())
		mustProvider(t, err)
		mustProvider(t, db.ORM.Create(&generation.Asset{
			ID: assetID, UserID: "trial-admin", ScopeID: scope.PersonalID("trial-admin"),
			StorageBackend: "local", StorageKey: assetID, ContentType: "image/png",
			ByteSize: info.Size, Width: info.Width, Height: info.Height,
		}).Error)
		testDraftTrial(t, call, &posts, assetID)
	})
	t.Run("manifest-audio", func(t *testing.T) { testManifestAudioTrial(t, call, &posts) })
	if marker := os.Getenv("MODEL_TRIAL_UI_DONE"); marker != "" {
		serveProviderPricingFixture(t, router, marker)
	}
}

func testManifestAudioTrial(t *testing.T, call directoryRequest, posts *atomic.Int32) {
	t.Helper()
	const base = "/api/v1/admin/"
	const path = base + "credits/model-trials/draft"
	var conn models.Connection
	enabled := true
	decodeBillingResponse(t, call("POST", base+"connections", "admin", models.ConnectionInput{Name: "Speech protocol",
		Provider: "openai-compatible", BaseURL: "https://speech.example/v1",
		APIKey: fixtureDirectoryKey, Enabled: &enabled}, 200), &conn)
	rate := "95000"
	m := &models.Manifest{Version: 1, SubmitPath: "/speech", SubmitEncoding: "form",
		ModelField: "engine", PromptField: "input", ResultPath: "url",
		Poll: &models.ManifestPoll{Path: "/speech/status", IDQuery: "job", IDPath: "id",
			StatusPath: "status", QueueAheadPath: "ahead", StagePath: "stage",
			Stages: map[string]string{"wait": "queued"},
			States: map[string]string{"done": "completed", "error": "failed", "pending": "processing"}}}
	in := agent.TrialInput{RequestID: "bebc7081-5f4a-48ac-b1e8-000000000040",
		PersonalDebit: true, Limit: rate, ConnectionVersion: conn.Version, Prompt: "Draft speech",
		DraftRate: &rate, Draft: &models.ModelInput{ConnectionID: conn.ID, Name: "unpublished speech",
			TemplateID: "custom:audio", CustomMedia: &models.CustomMedia{
				Protocol: "manifest", Manifest: m, AudioMode: "tts", UpstreamModel: "own-tts",
				PromptLimit: 1000, Source: "fixture", Parameters: []models.CustomMediaParameter{},
			}}}
	initial := posts.Load()
	var accepted agent.TrialView
	decodeBillingResponse(t, call("POST", path, "admin", in, 200), &accepted)
	v := waitDraftModelTrial(t, call, accepted.ID)
	if len(v.Assets) != 1 || v.Billing.Consumed == nil || *v.Billing.Consumed != rate || posts.Load() != initial+1 {
		t.Fatalf("speech archive or debit failed: %+v", v)
	}
	m.Poll, m.ResultPath = nil, ""
	for i, format := range []string{"wav", "mp3"} {
		m.SubmitPath, m.ResponseEncoding = "/speech-binary-"+format, "audio-"+format
		in.RequestID = fmt.Sprintf("bebc7081-5f4a-48ac-b1e8-00000000004%d", i+1)
		decodeBillingResponse(t, call("POST", path, "admin", in, 200), &accepted)
		v := waitDraftModelTrial(t, call, accepted.ID)
		if len(v.Assets) != 1 || v.Billing.Consumed == nil || *v.Billing.Consumed != rate ||
			posts.Load() != initial+int32(i+2) {
			t.Fatalf("binary %s speech archive or debit failed: %+v", format, v)
		}
	}
	m.SubmitPath, m.SubmitEncoding, m.ResponseEncoding = "/stream-speech/{model}", "json", "audio-json-wav"
	m.SubmitQuery = map[string]string{"voice": "{model}"}
	m.SubmitHeaders = map[string]string{"X-Model-Version": "{model}"}
	m.SubmitBody = map[string]any{"speech": map[string]any{"voice": "{model}", "text": "{prompt}"}}
	m.StreamAudio = &models.ManifestStream{DataPath: "payload.audio", EndPath: "event", EndValues: []string{"finished"}}
	m.UsagePath, m.Bill = "usage", &models.ManifestBill{AmountPath: "charge", Currency: "USD"}
	in.RequestID = "bebc7081-5f4a-48ac-b1e8-000000000043"
	decodeBillingResponse(t, call("POST", path, "admin", in, 200), &accepted)
	v = waitDraftModelTrial(t, call, accepted.ID)
	if len(v.Assets) != 1 || v.Billing.Consumed == nil || *v.Billing.Consumed != rate || posts.Load() != initial+4 ||
		v.Billing.SupplierBill == nil || v.Billing.SupplierBill.Amount != "0.004" || v.Billing.TokenUsage == nil {
		t.Fatalf("streamed speech archive, usage, or debit failed: %+v", v)
	}
	verifyStoredManifest(t, call, *in.Draft)
}

func verifyStoredManifest(t *testing.T, call directoryRequest, in models.ModelInput) {
	t.Helper()
	const path = "/api/v1/admin/models"
	disabled := false
	in.Enabled = &disabled
	manifest := in.CustomMedia.Manifest
	manifest.SubmitQuery["voice"] = "{fields.input}"
	call("POST", path, "admin", in, 400)
	manifest.SubmitQuery["voice"] = "{model}"
	call("POST", path, "user", in, 403)
	var created models.Published
	decodeBillingResponse(t, call("POST", path, "admin", in, 200), &created)
	var stored struct{ Models []models.Published }
	decodeBillingResponse(t, call("GET", path, "admin", nil, 200), &stored)
	for _, row := range stored.Models {
		if row.ID == created.ID && row.CustomMedia != nil && row.CustomMedia.Manifest != nil {
			m := row.CustomMedia.Manifest
			if m.ResponseEncoding != "audio-json-wav" || m.StreamAudio == nil ||
				m.StreamAudio.DataPath != "payload.audio" || m.SubmitPath != "/stream-speech/{model}" ||
				m.SubmitBody["speech"] == nil {
				t.Fatal("saved protocol fields were not preserved")
			}
			return
		}
	}
	t.Fatal("saved manifest not found")
}

func testDraftTrial(t *testing.T, call directoryRequest, posts *atomic.Int32, assetID string) {
	t.Helper()
	const base = "/api/v1/admin/"
	const path = base + "credits/model-trials/draft"
	var conn models.Connection
	enabled := true
	decodeBillingResponse(t, call("POST", base+"connections", "admin", models.ConnectionInput{Name: "Draft channel",
		Provider: "openai-compatible", BaseURL: "https://draft.example/v1",
		APIKey: fixtureDirectoryKey, Enabled: &enabled}, 200), &conn)
	rate, upstream, window, output := "100000", "draft-chat", 8192, 512
	in := agent.TrialInput{RequestID: "bebc7081-5f4a-48ac-b1e8-000000000019",
		PersonalDebit: true, Limit: "99999", ConnectionVersion: conn.Version, Prompt: "Draft trial",
		DraftRate: &rate, Draft: &models.ModelInput{ConnectionID: conn.ID, Name: "unpublished draft",
			TemplateID: models.ChatTemplateID, UpstreamModel: &upstream, ChatConfig: &models.ChatConfig{
				CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens",
				ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture",
				AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}}}
	initial := posts.Load()
	call("POST", path, "user", in, 403)
	call("POST", path, "admin", in, 422)
	if posts.Load() != initial {
		t.Fatal("under-authorized draft was sent")
	}
	in.Limit = rate
	var accepted, replay agent.TrialView
	decodeBillingResponse(t, call("POST", path, "admin", in, 200), &accepted)
	decodeBillingResponse(t, call("POST", path, "admin", in, 200), &replay)
	if accepted.ID != replay.ID || accepted.ModelVersion != 0 {
		t.Fatalf("draft replay was not preserved: %+v / %+v", accepted, replay)
	}
	changed := in
	changed.Prompt = "different"
	call("POST", path, "admin", changed, 409)
	list := call("GET", base+"models", "admin", nil, 200)
	if strings.Contains(list.Body.String(), "unpublished draft") {
		t.Fatal("draft trial exposed a saved model")
	}
	v := waitDraftModelTrial(t, call, accepted.ID)
	if v.Billing.Consumed == nil || *v.Billing.Consumed != rate || posts.Load() != initial+1 {
		t.Fatalf("draft settlement: %+v", v)
	}
	probe := in
	probe.RequestID = "bebc7081-5f4a-48ac-b1e8-000000000020"
	probe.ToolProbe = true
	probe.Draft.ChatConfig.SupportsImages = true
	maxImages := 1
	probe.Draft.ChatConfig.MaxImages = &maxImages
	probe.Images = []string{assetID}
	decodeBillingResponse(t, call("POST", path, "admin", probe, 200), &accepted)
	result := waitDraftModelTrial(t, call, accepted.ID)
	if result.Text != "工具调用参数校验通过" || result.Billing.Consumed == nil ||
		*result.Billing.Consumed != rate || posts.Load() != initial+2 {
		t.Fatalf("multimodal probe settlement: %+v", result)
	}

}

func waitDraftModelTrial(t *testing.T, call directoryRequest, id string) agent.TrialView {
	t.Helper()
	for until := time.Now().Add(30 * time.Second); time.Now().Before(until); {
		var rows []agent.TrialView
		decodeBillingResponse(t, call("GET", "/api/v1/admin/credits/model-trials/draft", "admin", nil, 200), &rows)
		if len(rows) == 0 || rows[0].ID != id {
			t.Fatalf("draft trial history: %+v", rows)
		}
		if rows[0].Status == "succeeded" {
			return rows[0]
		}
		switch rows[0].Status {
		case "queued", "submitting", "processing", "saving":
		default:
			t.Fatalf("draft failure: %+v", rows[0])
		}
		time.Sleep(200 * time.Millisecond)
	}
	t.Fatal("draft trial did not finish")
	return agent.TrialView{}
}

func trialTransport(t *testing.T, posts *atomic.Int32) *apimart.Client {
	var pic bytes.Buffer
	var firstSpeechPoll atomic.Int64
	mustProvider(t, png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 64, 64))))
	transport := imageTransport(func(req *http.Request) (*http.Response, error) {
		respond := func(data string) *http.Response {
			return &http.Response{StatusCode: 200, Header: make(http.Header),
				Body: io.NopCloser(strings.NewReader(data))}
		}
		if req.URL.Host == "cdn.example" && req.Header.Get("Authorization") == "" {
			if req.URL.Path == "/speech.wav" {
				return respond(string(voiceWAV(1))), nil
			}
			return respond(pic.String()), nil
		}
		if req.Header.Get("Authorization") != "Bearer "+fixtureDirectoryKey {
			return nil, fmt.Errorf("missing auth")
		}
		switch req.URL.Path {
		case "/v1/speech":
			if req.ParseForm() != nil || req.Form.Get("engine") != "own-tts" ||
				req.Form.Get("input") != "Draft speech" {
				return nil, fmt.Errorf("wrong speech form")
			}
			posts.Add(1)
			return respond(`{"id":"speech-1"}`), nil
		case "/v1/speech-binary-wav", "/v1/speech-binary-mp3":
			if req.ParseForm() != nil || req.Form.Get("engine") != "own-tts" ||
				req.Form.Get("input") != "Draft speech" {
				return nil, fmt.Errorf("wrong binary speech form")
			}
			posts.Add(1)
			if req.URL.Path == "/v1/speech-binary-wav" {
				out := respond(string(voiceWAV(1)))
				out.Header.Set("Content-Type", "audio/x-wav")
				return out, nil
			}
			audio, err := os.ReadFile("../../storage/testdata/sample.mp3")
			if err != nil {
				return nil, err
			}
			out := respond(string(audio))
			out.Header.Set("Content-Type", "audio/mpeg")
			return out, nil
		case "/v1/speech/status":
			if req.URL.Query().Get("job") != "speech-1" {
				return nil, fmt.Errorf("wrong speech job id")
			}
			if firstSpeechPoll.CompareAndSwap(0, time.Now().UnixMilli()) {
				return respond(`{"status":"pending","stage":"wait","ahead":2}`), nil
			}
			if time.Since(time.UnixMilli(firstSpeechPoll.Load())) < 9*time.Second {
				t.Error("queued speech was polled before the adaptive delay")
			}
			return respond(`{"status":"done","url":"https://cdn.example/speech.wav"}`), nil
		case "/v1/stream-speech/own-tts":
			var body struct{ Speech struct{ Voice, Text string } }
			if json.NewDecoder(req.Body).Decode(&body) != nil || body.Speech.Voice != "own-tts" ||
				body.Speech.Text != "Draft speech" || req.URL.Query().Get("voice") != "own-tts" ||
				req.Header.Get("X-Model-Version") != "own-tts" {
				return nil, fmt.Errorf("wrong streamed speech request")
			}
			posts.Add(1)
			audio := voiceWAV(1)
			first := base64.StdEncoding.EncodeToString(audio[:64])
			second := base64.StdEncoding.EncodeToString(audio[64:])
			out := respond(fmt.Sprintf(`{"payload":{"audio":%q}}`+"\n"+`{"payload":{"audio":%q},`+
				`"event":"finished","usage":{"input_tokens":2,"output_tokens":5},"charge":0.004}`, first, second))
			out.Header.Set("Content-Type", "application/x-ndjson")
			return out, nil
		case "/v1/pricing/model":
			q := req.URL.Query()
			if q.Get("model") != trialVariant(q.Get("resolution")) {
				return nil, fmt.Errorf("wrong quote variant")
			}
			return respond(`{"currency":"USD","unit":"per_image","total_usd":0.02}`), nil
		case "/v1/draw":
			var body struct{ Engine, Resolution string }
			if json.NewDecoder(req.Body).Decode(&body) != nil || body.Engine != trialVariant(body.Resolution) {
				return nil, fmt.Errorf("wrong variant")
			}
			posts.Add(1)
			return respond(`{"id":"job-` + body.Engine + `"}`), nil
		case "/v1/jobs/job-actual-4k", "/v1/jobs/job-base":
			return respond(`{"state":"done","url":"https://cdn.example/draw.png","cost":0.02}`), nil
		case "/v1/logs/requests/trial.1":
			bill := `{"request_id":"trial.1","data":[{"id":"trial.1","type":"consume","cost_usd":0.01}]}`
			return respond(bill), nil
		case "/v1/chat/completions":
			posts.Add(1)
			body, err := io.ReadAll(req.Body)
			if err != nil {
				return nil, err
			}
			if bytes.Contains(body, []byte("validate_trial")) {
				if !bytes.Contains(body, []byte("data:image/jpeg;base64,")) {
					t.Error("trial did not use its authorized image")
				}
				first := `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"probe",` +
					`"function":{"name":"validate_trial"}}]}}]}`
				second := `data: {"choices":[{"delta":{"tool_calls":[{"index":0,` +
					`"function":{"arguments":"{\"marker\":\"ok\"}"}}]},"finish_reason":"tool_calls"}],` +
					`"usage":{"prompt_tokens":100,"completion_tokens":20}}`
				return respond(first + "\n\n" + second + "\n\ndata: [DONE]\n\n"), nil
			}

			r := respond(`data: {"choices":[{"delta":{"content":"trial ok"},"finish_reason":"stop"}] ,` +
				`"usage":{"prompt_tokens":3,"completion_tokens":2}}

data: [DONE]

`)
			r.Header.Set("X-Oneapi-Request-Id", "trial.1")
			return r, nil
		}
		return nil, fmt.Errorf("unexpected trial request")
	})
	return &apimart.Client{HTTP: &http.Client{Transport: transport}}
}

func trialVariant(size string) string {
	if size == "4K" {
		return "actual-4k"
	}
	return "base"
}

func seedTrialModels(t *testing.T, call directoryRequest, posts *atomic.Int32) {
	const base = "/api/v1/admin/"
	var conn models.Connection
	enabled := true
	decodeBillingResponse(t, call("POST", base+"connections", "admin", models.ConnectionInput{Name: "Trial channel",
		Provider: "openai-compatible", BaseURL: "https://api.apimart.ai/v1",
		APIKey: fixtureDirectoryKey, Enabled: &enabled}, 200), &conn)
	m := &models.Manifest{Version: 1, SubmitPath: "/draw", ModelField: "engine",
		PromptField: "input", ResultPath: "url",
		Bill: &models.ManifestBill{Currency: "USD", AmountPath: "cost"},
		Poll: &models.ManifestPoll{Path: "/jobs/{id}", IDPath: "id", StatusPath: "state",
			States: map[string]string{"done": "completed", "error": "failed"}}}
	media := &models.CustomMedia{Protocol: "manifest", Manifest: m, Source: "fixture",
		PromptLimit: 1000, UpstreamModel: "base",
		Parameters: []models.CustomMediaParameter{{Key: "resolution", Target: "resolution",
			Label: "Resolution", Values: []any{"1K", "4K"}, Default: "4K"}}}
	variants := models.UpstreamVariants{{When: map[string]any{"resolution": "4K"}, UpstreamModel: "actual-4k"}}
	disabled := false
	model, window, output := "fixture-chat", 8192, 512
	for i, item := range []models.ModelInput{
		{Name: "Trial chat", TemplateID: models.ChatTemplateID, UpstreamModel: &model, ChatConfig: &models.ChatConfig{
			CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens",
			ContextWindow: &window, MaxOutputTokens: &output,
			CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}},
		{Name: "Trial image", TemplateID: "custom:image", CustomMedia: media, UpstreamVariants: &variants},
	} {
		item.Enabled, item.ConnectionID = &disabled, conn.ID
		var saved models.Published
		path := base + "models"
		decodeBillingResponse(t, call("POST", path, "admin", item, 200), &saved)
		var catalog struct{ Items []credits.PriceModel }
		decodeBillingResponse(t, call("GET", base+"credits/prices", "admin", nil, 200), &catalog)
		revision := ""
		for _, entry := range catalog.Items {
			if entry.Model.ID == saved.ID {
				revision = entry.Model.Revision
			}
		}
		call("PUT", base+"credits/prices/"+saved.ID, "admin", credits.PriceInput{TemplateRevision: revision,
			Rules: []credits.Rule{{Unit: "request", Rate: "123456"}}}, 200)
		in := agent.TrialInput{RequestID: fmt.Sprintf("bebc7081-5f4a-48ac-b1e8-%012d", i), ModelVersion: saved.Version,
			ConnectionVersion: conn.Version, PersonalDebit: true, Limit: "123455",
			Prompt: "trial", Parameters: map[string]any{}}
		if i == 1 {
			in.Parameters["resolution"] = "4K"
			for _, size := range []string{"1K", "4K"} {
				call("POST", base+"credits/prices/"+saved.ID+"/supplier-quote", "admin", credits.PriceSample{
					TemplateRevision: revision, Parameters: map[string]any{"resolution": size}}, 200)
			}
		}
		path = base + "credits/model-trials/" + saved.ID
		call("POST", path, "user", in, 403)
		call("POST", path, "admin", in, 422)
		in.Limit = "123456"
		call("POST", path, "admin", in, 409)
		if posts.Load() != int32(i) {
			t.Fatal("unapproved request reached provider")
		}
		for attempt := 0; attempt <= i; attempt++ {
			if attempt == 1 {
				in.RequestID = "bebc7081-5f4a-48ac-b1e8-000000000003"
				in.Parameters["resolution"] = "1K"
				in.Prompt = "trial"
			}
			call("POST", path, "admin", in, 200)
			call("POST", path, "admin", in, 200)
			in.Prompt = "different"
			call("POST", path, "admin", in, 409)
			var rows []agent.TrialView
			for until := time.Now().Add(45 * time.Second); time.Now().Before(until); {
				decodeBillingResponse(t, call("GET", path, "admin", nil, 200), &rows)
				if len(rows) != attempt+1 {
					t.Fatal("missing trial")
				}
				if rows[0].Status == "succeeded" || rows[0].Status == "failed" || rows[0].Status == "uncertain" {
					break
				}
				time.Sleep(200 * time.Millisecond)
			}
			v := rows[0]
			if v.Status != "succeeded" || v.Billing.Consumed == nil || *v.Billing.Consumed != "123456" ||
				posts.Load() != int32(i+1+attempt) {
				t.Fatalf("trial %d %s %s %s %s", i, v.Status, v.Error, v.Billing.State, v.Billing.Reason)
			}
			if i == 1 {
				actual := trialVariant(in.Parameters["resolution"].(string))
				if v.UpstreamModel != actual || v.Billing.UpstreamModel != actual {
					t.Fatalf("variant in trial %s / charge %s, want %s",
						v.UpstreamModel, v.Billing.UpstreamModel, actual)
				}
			}
			if i == 0 && (v.Text != "trial ok" || v.Billing.SupplierBill == nil ||
				v.Billing.SupplierBill.Amount != "0.01") {
				t.Fatal("chat result")
			}
			if i == 1 && (len(v.Assets) != 1 ||
				v.Billing.SupplierBill == nil ||
				v.Billing.SupplierBill.Amount != "0.02") {
				t.Fatal("missing archived output or receipt")
			}
		}
	}
}

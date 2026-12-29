package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	gatewayapi "opengencanvas.local/server/internal/httpapi/gateway"
	modelsapi "opengencanvas.local/server/internal/httpapi/models"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/relay"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

const relayPath = "/api/v1/admin/relay-plugins"
const relayPassword = "Relay browser fixture 23!"

func apiMartDirectory(t *testing.T) string {
	t.Helper()
	ids := []string{
		"gpt-4.1-mini", "gpt-4o", "gpt-5.4", "gpt-6.1-sol", "claude-opus-5-5", "gemini-4-argon",
		"deepseek-v4.1-flash", "qwen3.8-max", "glm-5.3", "grok-4.7", "kimi-k3", "minimax-m3",
		"o4-mini", "step-3.7-flash", "ai-music", "ai-music", "unknown-model", "seedance-1-5-pro",
	}
	for _, m := range (&models.Directory{}).AdminCatalog() {
		if m.Provider == "apimart" && m.UpstreamModel != "suno" {
			ids = append(ids, m.UpstreamModel)
		}
	}
	rows := []map[string]string{}
	for _, id := range ids {
		rows = append(rows, map[string]string{"id": id})
	}
	data, err := json.Marshal(map[string]any{"data": rows})
	mustProvider(t, err)
	return string(data)
}

func relayClient(t *testing.T, reads *atomic.Int64) *apimart.Client {
	t.Helper()
	directory := apiMartDirectory(t)
	mock := imageTransport(func(req *http.Request) (*http.Response, error) {
		reads.Add(1)
		if req.Method != "GET" {
			t.Errorf("unexpected billable method %s", req.Method)
		}
		status := 200
		data := ""
		switch req.URL.Host + req.URL.Path {
		case "api.apimart.ai/v1/balance":
			data = `{"success":true}`
		case "api.apimart.ai/v1/models":
			data = directory
		case "openrouter.ai/api/v1/models/user":
			data = `{"data":[{"id":"openai/gpt-4.1-mini"},{"id":"unreviewed"}]}`
		case "api.siliconflow.cn/v1/models":
			data = `{"data":[{"id":"Qwen/Qwen3.8-27B"},{"id":"Qwen/Qwen-Image"},{"id":"Kwai-Kolors/Kolors"}]}`
		case "www.dmxapi.cn/v1/models":
			data = `{"data":[{"id":"gpt-4.1"}]}`
		default:
			t.Error("unexpected destination")
		}
		switch req.Header.Get("Authorization") {
		case "Bearer " + fixtureDirectoryKey:
		case "Bearer no-match":
			if req.URL.Path != "/v1/balance" {
				data = `{"data":[{"id":"OPENAI/GPT-4.1"},{"id":"KLING-V3"}]}`
			}
		case "Bearer offline":
			status = 503
		default:
			status = 401
			data = fixtureDirectoryKey
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	return &apimart.Client{HTTP: &http.Client{Transport: mock}}
}

func relayLogin(t *testing.T, db *database.DB, accounts *auth.Service) map[string]string {
	t.Helper()
	hash, err := auth.HashPassword(relayPassword)
	mustProvider(t, err)
	tokens := map[string]string{}
	for _, role := range []string{"admin", "user"} {
		u := auth.User{ID: "relay-" + role, Email: "relay-" + role + "@example.test", PasswordHash: hash, Role: role}
		mustProvider(t, db.ORM.Create(&u).Error)
		mustProvider(t, scope.EnsurePersonal(db.ORM, u.ID))
		_, token, err := accounts.Login(t.Context(), u.Email, relayPassword)
		mustProvider(t, err)
		tokens[role] = token
	}
	return tokens
}

func TestRelayPluginsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("fresh isolated database required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	db, err := database.Open(t.Context(), dsn)
	mustProvider(t, err)
	defer db.Close()
	mustProvider(t, database.Migrate(t.Context(), db))
	accounts := auth.New(db.ORM, "http://127.0.0.1:3043", nil)
	accounts.AdminPublicURL = "http://127.0.0.1:3044"
	tokens := relayLogin(t, db, accounts)
	ms, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{13}, 32)))
	mustProvider(t, err)
	plugins, err := relay.Load("")
	mustProvider(t, err)
	var reads atomic.Int64
	client := relayClient(t, &reads)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpapi.New(func(c context.Context) error { return database.Ready(c, db) }, logger, accounts)
	gatewayapi.Register(router, accounts, ms.Directory, client)
	registerModelRoutes(router, accounts, ms)
	modelsapi.RegisterRelays(router, accounts, &relay.Service{Store: ms, Client: client, Plugins: plugins})
	platformapi.Register(router, accounts, &platform.Service{DB: db.ORM}, nil, ms)
	creditsapi.Register(router, accounts, ms, client, nil)
	agents, err := agent.New(db, ms, "", "", "")
	mustProvider(t, err)
	agentapi.Register(router, accounts, agents)
	if marker := os.Getenv("RELAY_UI_DONE"); marker != "" {
		serveProviderPricingFixture(t, router, marker)
		return
	}
	request := func(method, path, role string, in any, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, err := json.Marshal(in)
		mustProvider(t, err)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", accounts.AdminPublicURL)
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		if role != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[role]})
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if strings.Contains(w.Body.String(), fixtureDirectoryKey) {
			t.Fatal("credential in response")
		}
		if w.Code != want {
			t.Fatalf("%s %s: %d want %d %.160s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	testRelayInstall(t, db, request, &reads)
	verifyRelayImage(t, ms)
}

func testRelayInstall(t *testing.T, db *database.DB, request directoryRequest, reads *atomic.Int64) {
	t.Helper()
	request("GET", relayPath, "", nil, 401)
	request("GET", relayPath, "user", nil, 403)
	var catalog relay.Catalog
	decodeBillingResponse(t, request("GET", relayPath, "admin", nil, 200), &catalog)
	if !catalog.CanPublish {
		t.Fatal("expected shadow billing")
	}
	revisions := map[string]string{}
	for _, p := range catalog.Plugins {
		revisions[p.ID] = p.Revision
	}
	install := func(id, key string, publish bool, want int) relay.Result {
		t.Helper()
		input := relay.Input{APIKey: key, Revision: revisions[id], Publish: &publish}
		w := request("POST", relayPath+"/"+id+"/install", "admin", input, want)
		var result relay.Result
		if want == 200 {
			decodeBillingResponse(t, w, &result)
		}
		return result
	}
	path := relayPath + "/openrouter/install"
	input := map[string]any{"apiKey": fixtureDirectoryKey, "revision": "wrong", "publish": true}
	request("POST", path, "user", input, 403)
	request("POST", path, "admin", input, 409)
	input["baseUrl"] = "https://other.example/v1"
	request("POST", path, "admin", input, 400)
	if reads.Load() != 0 {
		t.Fatal("invalid request contacted provider")
	}
	install("openrouter", "bad", true, 422)
	install("openrouter", "offline", true, 502)
	install("openrouter", "no-match", true, 422)
	install("apimart", "bad", true, 422)
	install("apimart", "no-match", true, 422)
	mustProvider(t, db.ORM.Exec("ALTER TABLE retail_listings ADD CONSTRAINT reject_publish CHECK(false)").Error)
	install("openrouter", fixtureDirectoryKey, true, 500)
	install("apimart", fixtureDirectoryKey, true, 500)
	mustProvider(t, db.ORM.Exec("ALTER TABLE retail_listings DROP CONSTRAINT reject_publish").Error)
	for _, table := range []string{"provider_connections", "published_models", "model_price_books", "retail_listings"} {
		var n int64
		mustProvider(t, db.ORM.Table(table).Count(&n).Error)
		if n != 0 {
			t.Fatal("failure left rows in " + table)
		}
	}
	result := install("openrouter", fixtureDirectoryKey, true, 200)
	if !result.Published || len(result.Installed) != 1 || result.Installed[0] != "openai/gpt-4.1-mini" ||
		len(result.Skipped) != 3 || result.Skipped[0] != "openai/gpt-4.1" {
		t.Fatal(result)
	}
	var row models.Connection
	mustProvider(t, db.ORM.First(&row, "id = ?", result.ConnectionID).Error)
	if !row.LastTestOK || !row.Enabled || len(row.EncryptedKey) == 0 ||
		bytes.Contains(row.EncryptedKey, []byte(fixtureDirectoryKey)) {
		t.Fatal("connection not verified or credential not encrypted")
	}
	before := reads.Load()
	install("openrouter", fixtureDirectoryKey, true, 409)
	if reads.Load() != before {
		t.Fatal("duplicate contacted upstream")
	}
	before = reads.Load()
	full := install("apimart", fixtureDirectoryKey, true, 200)
	if !full.Published || len(full.Installed) != 57 || len(full.Skipped) != 0 ||
		full.Unsupported != 2 || reads.Load()-before != 2 {
		t.Fatal("APIMart bindings", full)
	}
	install("apimart", fixtureDirectoryKey, true, 409)
	if len(install("siliconflow", fixtureDirectoryKey, true, 200).Installed) != 3 {
		t.Fatal("SiliconFlow bindings")
	}
	checkRelayCatalogs(t, request)
	policy := platform.Service{DB: db.ORM}
	setting, err := policy.Get(t.Context())
	mustProvider(t, err)
	setting.Policy.CreditBillingMode = platform.CreditBillingEnforced
	_, err = policy.Update(t.Context(), "relay-admin", setting)
	mustProvider(t, err)
	install("dmxapi", fixtureDirectoryKey, true, 409)
	if install("dmxapi", fixtureDirectoryKey, false, 200).Published {
		t.Fatal("published in formal mode")
	}
	checkRelayCatalogs(t, request)
}

func checkRelayCatalogs(t *testing.T, request directoryRequest) {
	t.Helper()
	for path, want := range map[string]int{
		"/api/v1/models": 45, "/api/v1/agent/models": 16, "/api/v1/agent/models?scope=script": 5,
	} {
		var catalog struct{ Models []struct{ Name string } }
		decodeBillingResponse(t, request("GET", path, "user", nil, 200), &catalog)
		if len(catalog.Models) != want {
			t.Fatalf("%s got %v, want %d", path, catalog.Models, want)
		}
	}
}

// Exercise the saved binding and wire adapter, including the case-sensitive
// model identifier, required size field and the provider's image URL selector.
func verifyRelayImage(t *testing.T, ms *storefront.Service) {
	t.Helper()
	ctx := t.Context()
	catalog, err := ms.Public(ctx)
	mustProvider(t, err)
	var model models.PublicModel
	for _, item := range catalog {
		if item.Name == "Qwen Image" {
			model = item
		}
	}
	params := map[string]any{"image_size": "1328x1328"}
	target, err := ms.PrepareMedia(ctx, model.ID, model.Revision, params, false)
	mustProvider(t, err)
	if target.Protocol == nil || target.Protocol.Manifest == nil {
		t.Fatal("missing image adapter")
	}
	mock := imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.Method != "POST" || req.URL.String() != "https://api.siliconflow.cn/v1/images/generations" ||
			req.Header.Get("Authorization") != "Bearer "+fixtureDirectoryKey {
			t.Fatal("invalid relay request")
		}
		var body map[string]any
		mustProvider(t, json.NewDecoder(req.Body).Decode(&body))
		if body["model"] != "Qwen/Qwen-Image" || body["image_size"] != "1328x1328" || body["prompt"] != "a lighthouse" {
			t.Fatal("incorrect image request mapping")
		}
		data := `{"images":[{"url":"https://cdn.example.test/result.png"}]}`
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	client := apimart.Client{HTTP: &http.Client{Transport: mock}}
	_, result, err := client.SubmitManifest(ctx, target.Runtime, target.UpstreamModel, "a lighthouse",
		params, nil, nil, "", *target.Protocol, false)
	mustProvider(t, err)
	if result == nil || result.ImageURL != "https://cdn.example.test/result.png" {
		t.Fatal("incorrect image result")
	}
}

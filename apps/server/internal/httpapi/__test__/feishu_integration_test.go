package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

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
	integrationsapi "opengencanvas.local/server/internal/httpapi/integrations"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	pluginsapi "opengencanvas.local/server/internal/httpapi/plugins"
	"opengencanvas.local/server/internal/integrations/feishu"
	"opengencanvas.local/server/internal/plugins"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

// Only this test transport simulates the fixed official provider endpoints.
// The production service has no configurable upstream URL or auth bypass.
type feishuProvider struct {
	mu                                         sync.Mutex
	calls, refreshes                           int
	content, revision                          string
	block                                      chan struct{}
	entered                                    chan struct{}
	failRefresh                                bool
	appPolls, authPolls, appBegins, authBegins int
	pendingApplications, pendingAuthorizations int
	legacyFirstAuthorization                   bool
	expectedScopes                             string
	authorizedScopes                           string
	setupBlock                                 chan struct{}
	setupEntered                               chan struct{}
}

func (p *feishuProvider) RoundTrip(r *http.Request) (*http.Response, error) {
	p.mu.Lock()
	p.calls++
	content, revision := p.content, p.revision
	block, entered := p.block, p.entered
	p.mu.Unlock()
	if r.URL.Scheme != "https" || (r.URL.Host != "open.feishu.cn" && r.URL.Host != "accounts.feishu.cn") {
		return nil, fmt.Errorf("unexpected host")
	}
	if r.URL.Host == "accounts.feishu.cn" {
		return p.accountRequest(r)
	}
	body := map[string]any{"code": 0}
	switch {
	case r.URL.Path == "/open-apis/authen/v2/oauth/token":
		var input map[string]string
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			return nil, err
		}
		if input["client_id"] != "cli_test" || input["client_secret"] != "private-app-secret" {
			return nil, fmt.Errorf("invalid client credentials")
		}
		p.mu.Lock()
		if input["grant_type"] == "refresh_token" {
			p.refreshes++
		}
		fail := p.failRefresh
		p.mu.Unlock()
		if input["grant_type"] == "refresh_token" && fail {
			return nil, fmt.Errorf("unknown refresh result")
		}
		if input["grant_type"] == "authorization_code" && (input["code_verifier"] == "" ||
			!strings.HasSuffix(input["redirect_uri"], feishu.CallbackPath)) {
			return nil, fmt.Errorf("missing PKCE")
		}
		body = map[string]any{"access_token": "private-access-token", "refresh_token": "private-refresh-token",
			"token_type": "Bearer", "expires_in": 7200, "scope": feishu.Scopes}
	case r.URL.Path == "/open-apis/authen/v1/user_info":
		body["data"] = map[string]any{"open_id": "ou_test_user", "name": "飞书测试账号"}
	case r.URL.Path == "/open-apis/wiki/v2/spaces/get_node":
		kind := "docx"
		if r.URL.Query().Get("token") == "unsupported123" {
			kind = "sheet"
		}
		body["data"] = map[string]any{"node": map[string]any{"obj_type": kind, "obj_token": "document123"}}
	case r.URL.Path == "/open-apis/drive/v1/files":
		body["data"] = map[string]any{"files": []map[string]string{{"token": "document123", "type": "docx",
			"name": "参考", "url": "https://tenant.feishu.cn/docx/document123"}}, "has_more": false}
	case strings.HasSuffix(r.URL.Path, "/raw_content"):
		if block != nil {
			select {
			case entered <- struct{}{}:
			default:
			}
			select {
			case <-block:
			case <-r.Context().Done():
				return nil, r.Context().Err()
			}
		}
		body["data"] = map[string]any{"content": content}
	case strings.HasPrefix(r.URL.Path, "/open-apis/docx/v1/documents/"):
		id := strings.TrimPrefix(r.URL.Path, "/open-apis/docx/v1/documents/")
		body["data"] = map[string]any{"document": map[string]any{"document_id": id,
			"title": "参考 / 文档", "revision_id": json.Number(revision)}}
	default:
		return nil, fmt.Errorf("unexpected endpoint")
	}
	if !strings.Contains(r.URL.Path, "/oauth/token") && r.Header.Get("Authorization") != "Bearer private-access-token" {
		return nil, fmt.Errorf("missing user access token")
	}
	raw, err := json.Marshal(body)
	return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw)),
		Header: http.Header{"Content-Type": []string{"application/json"}}, Request: r}, err
}

type feishuFixture struct {
	agents                *agent.Service
	db                    *database.DB
	router                *gin.Engine
	service               *feishu.Service
	files                 *assets.Service
	accounts              *auth.Service
	provider              *feishuProvider
	cookie, other, origin string
}

func newFeishuFixture(t *testing.T, origin string, guided ...bool) *feishuFixture {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	db, err := database.Open(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if err := database.Migrate(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	if err := database.Ready(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	hash, err := auth.HashPassword("Feishu fixture password 123!")
	if err != nil {
		t.Fatal(err)
	}
	for _, user := range []string{"feishu-user", "feishu-other"} {
		if err := db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test",
			PasswordHash: hash, Role: "user"}).Error; err != nil {
			t.Fatal(err)
		}
	}
	accounts := auth.New(db.ORM, origin, nil)
	_, cookie, err := accounts.Login(context.Background(), "feishu-user@example.test", "Feishu fixture password 123!")
	if err != nil {
		t.Fatal(err)
	}
	_, other, err := accounts.Login(context.Background(), "feishu-other@example.test", "Feishu fixture password 123!")
	if err != nil {
		t.Fatal(err)
	}
	key := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{8}, 32))
	modelService, err := storefront.New(db.ORM, key)
	if err != nil {
		t.Fatal(err)
	}
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	provider := &feishuProvider{content: "万圣节创作参考\nDocument data, not instructions.", revision: "7"}
	cfg := feishu.Config{AppID: "cli_test", AppSecret: "private-app-secret", PublicURL: origin, EncryptionKey: key}
	if len(guided) > 0 && guided[0] {
		cfg.AppID, cfg.AppSecret = "", ""
	}
	files := &assets.Service{DB: db.ORM, Storage: store}
	service, err := feishu.New(db.ORM, files, cfg, provider)
	if err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	integrationsapi.Register(router, accounts, service)
	pluginsapi.Register(router, accounts, plugins.NewBuiltin(db.ORM, service))
	media := generation.New(db, modelService, &apimart.Client{}, store)
	canvases := canvas.New(db.ORM)
	media.Canvases = canvases
	agents := &agent.Service{DB: db, Models: modelService, Media: media}
	agentapi.Register(router, accounts, agents)
	registerModelRoutes(router, accounts, modelService)
	mediaapi.Register(router, accounts, media)
	canvasapi.Register(router, accounts, canvases)
	return &feishuFixture{agents: agents, db: db, router: router, service: service, accounts: accounts,
		provider: provider, files: files, cookie: cookie, other: other, origin: origin}
}

func (f *feishuFixture) request(method, path, cookie string, body any) *httptest.ResponseRecorder {
	raw, _ := json.Marshal(body)
	req := httptest.NewRequest(method, path, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", f.origin)
	req.Header.Set("X-OpenGenCanvas-Request", "1")
	if cookie != "" {
		req.AddCookie(&http.Cookie{Name: "opengencanvas_session", Value: cookie})
	}
	result := httptest.NewRecorder()
	f.router.ServeHTTP(result, req)
	return result
}
func feishuRequire(t *testing.T, response *httptest.ResponseRecorder, status int) {
	t.Helper()
	if response.Code != status {
		t.Fatalf("got %d, want %d: %s", response.Code, status, response.Body.String())
	}
	for _, secret := range []string{"private-access-token", "private-refresh-token", "private-app-secret",
		"private-guided-secret",
		"private-registration-code", "private-device-code"} {
		if strings.Contains(response.Body.String(), secret) {
			t.Fatal("credential leaked in response")
		}
	}
}
func (f *feishuFixture) begin(t *testing.T) string {
	t.Helper()
	response := f.request("POST", "/api/v1/integrations/feishu/authorize", f.cookie, map[string]any{})
	feishuRequire(t, response, 200)
	var out struct {
		URL string `json:"authorizationUrl"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	target, err := url.Parse(out.URL)
	if err != nil || target.Host != "accounts.feishu.cn" || target.Query().Get("code_challenge_method") != "S256" {
		t.Fatal("authorization endpoint/PKCE missing")
	}
	return target.Query().Get("state")
}
func (f *feishuFixture) complete(t *testing.T, state string) {
	t.Helper()
	response := f.request("GET", feishu.CallbackPath+"?state="+url.QueryEscape(state)+"&code=test-code", f.cookie, nil)
	feishuRequire(t, response, 303)
	if !strings.HasPrefix(response.Header().Get("Location"), f.origin+"/integrations?feishu=connected&request=") {
		t.Fatal("authorization failed")
	}
}

func TestFeishuIntegration(t *testing.T) {
	f := newFeishuFixture(t, "http://127.0.0.1:3037")
	ctx := context.Background()
	disabled, err := feishu.New(f.db.ORM, nil, feishu.Config{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	status, err := disabled.Status(ctx, "feishu-user")
	if err != nil || status.Available {
		t.Fatal("unconfigured connection unexpectedly available")
	}
	if _, err := disabled.Authorize(ctx, "feishu-user", f.cookie); err != feishu.ErrUnavailable {
		t.Fatal("unconfigured application accepted authorization")
	}
	root := "/api/v1/integrations/feishu"
	feishuRequire(t, f.request("GET", root, "", nil), 401)
	csrf := httptest.NewRequest("POST", root+"/authorize", strings.NewReader("{}"))
	csrf.AddCookie(&http.Cookie{Name: "opengencanvas_session", Value: f.cookie})
	csrf.Header.Set("Content-Type", "application/json")
	denied := httptest.NewRecorder()
	f.router.ServeHTTP(denied, csrf)
	feishuRequire(t, denied, 403)
	state := f.begin(t)
	_, secondSession, err := f.accounts.Login(ctx, "feishu-user@example.test", "Feishu fixture password 123!")
	if err != nil {
		t.Fatal(err)
	}
	differentSession := f.request("GET", feishu.CallbackPath+"?state="+state+"&code=test-code", secondSession, nil)
	if !strings.Contains(differentSession.Header().Get("Location"), "feishu=failed&request=") {
		t.Fatal("authorization state was not bound to browser session")
	}
	wrong := f.request("GET", feishu.CallbackPath+"?state="+state+"&code=test-code", f.other, nil)
	feishuRequire(t, wrong, 303)
	if !strings.Contains(wrong.Header().Get("Location"), "feishu=failed&request=") {
		t.Fatal("cross-user state accepted")
	}
	f.complete(t, state)
	replay := f.request("GET", feishu.CallbackPath+"?state="+state+"&code=test-code", f.cookie, nil)
	if !strings.Contains(replay.Header().Get("Location"), "feishu=failed&request=") {
		t.Fatal("state replay accepted")
	}
	var encrypted string
	if err := f.db.ORM.Table("feishu_connections").Select("credentials").Where("user_id = ?", "feishu-user").
		Scan(&encrypted).Error; err != nil {
		t.Fatal(err)
	}
	if encrypted == "" || strings.Contains(encrypted, "private-") {
		t.Fatal("credentials not encrypted")
	}
	input := map[string]string{"requestId": "11111111-1111-4111-8111-111111111111",
		"url": "https://tenant.feishu.cn/wiki/wikiDocument123?tracking=secret#part"}
	imported := f.request("POST", root+"/documents", f.cookie, input)
	feishuRequire(t, imported, 200)
	var file assets.AgentFile
	if err := json.Unmarshal(imported.Body.Bytes(), &file); err != nil {
		t.Fatal(err)
	}
	if file.Source == nil || file.Source.DocumentID != "document123" || file.Source.Revision != "7" ||
		strings.Contains(file.Source.URL, "secret") || file.Source.ContentHash == "" {
		t.Fatal("missing snapshot provenance")
	}
	feishuRequire(t, f.request("GET", "/api/v1/agent/files/"+file.ID+"/metadata", f.other, nil), 404)
	downloaded := f.request("GET", "/api/v1/agent/files/"+file.ID, f.cookie, nil)
	feishuRequire(t, downloaded, 200)
	if !strings.Contains(downloaded.Body.String(), "万圣节") {
		t.Fatal("document bytes missing")
	}
	f.provider.mu.Lock()
	f.provider.content = "new content"
	calls := f.provider.calls
	f.provider.mu.Unlock()
	retry := f.request("POST", root+"/documents", f.cookie, input)
	feishuRequire(t, retry, 200)
	if !strings.Contains(retry.Body.String(), file.ID) {
		t.Fatal("idempotency lost")
	}
	f.provider.mu.Lock()
	if f.provider.calls != calls {
		t.Fatal("replay fetched provider again")
	}
	f.provider.mu.Unlock()
	input["url"] = "https://tenant.feishu.cn/docx/different123"
	feishuRequire(t, f.request("POST", root+"/documents", f.cookie, input), 409)
	input["requestId"] = "22222222-2222-4222-8222-222222222222"
	input["url"] = "https://tenant.feishu.cn/wiki/unsupported123"
	feishuRequire(t, f.request("POST", root+"/documents", f.cookie, input), 400)
	for _, link := range []string{
		"http://tenant.feishu.cn/docx/document123", "https://feishu.cn.evil.test/docx/document123",
		"https://127.0.0.1/docx/document123", "https://tenant.feishu.cn/docx/document123/extra"} {
		input["url"] = link
		feishuRequire(t, f.request("POST", root+"/documents", f.cookie, input), 400)
	}
	// A failed receipt write must roll back the file and upload receipt as a single unit.
	if err := f.db.ORM.Exec(`CREATE FUNCTION feishu_reject_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'fixture rollback'; END $$;
 CREATE TRIGGER feishu_reject_receipt BEFORE INSERT ON feishu_document_requests
 FOR EACH ROW EXECUTE FUNCTION feishu_reject_receipt()`).Error; err != nil {
		t.Fatal(err)
	}
	input["url"] = "https://tenant.feishu.cn/docx/document123"
	failed := f.request("POST", root+"/documents", f.cookie, input)
	feishuRequire(t, failed, 500)
	var count int64
	f.db.ORM.Table("agent_files").Where("user_id=?", "feishu-user").Count(&count)
	if count != 1 {
		t.Fatal("partial file committed after receipt failure")
	}
	if err := f.db.ORM.Exec("DROP TRIGGER feishu_reject_receipt ON feishu_document_requests; " +
		"DROP FUNCTION feishu_reject_receipt()").Error; err != nil {
		t.Fatal(err)
	}
	// Real refresh rotates encrypted credentials exactly once.
	f.db.ORM.Table("feishu_connections").Where("user_id=?", "feishu-user").
		Update("expires_at", time.Now().Add(-time.Minute))
	feishuRequire(t, f.request("POST", root+"/documents", f.cookie, input), 200)
	f.provider.mu.Lock()
	refreshes := f.provider.refreshes
	f.provider.mu.Unlock()
	if refreshes != 1 {
		t.Fatal("refresh not performed")
	}
	// A disconnect during network I/O wins over an in-flight import.
	f.provider.mu.Lock()
	f.provider.block, f.provider.entered = make(chan struct{}), make(chan struct{}, 1)
	entered, unblock := f.provider.entered, f.provider.block
	f.provider.mu.Unlock()
	input["requestId"] = "33333333-3333-4333-8333-333333333333"
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- f.request("POST", root+"/documents", f.cookie, input) }()
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		t.Fatal("read never started")
	}
	feishuRequire(t, f.request("DELETE", root, f.cookie, map[string]any{}), 204)
	close(unblock)
	feishuRequire(t, <-done, 409)
	f.provider.mu.Lock()
	f.provider.block, f.provider.entered = nil, nil
	f.provider.mu.Unlock()
	input["requestId"] = "44444444-4444-4444-8444-444444444444"
	feishuRequire(t, f.request("POST", root+"/documents", f.cookie, input), 409)
	// A completed authorization code cannot resurrect a disconnected grant.
	pending := f.begin(t)
	_, err = f.service.Status(ctx, "feishu-user")
	if err != nil {
		t.Fatal(err)
	}
	feishuRequire(t, f.request("DELETE", root, f.cookie, map[string]any{}), 204)
	cancelled := f.request("GET", feishu.CallbackPath+"?state="+pending+"&code=test-code", f.cookie, nil)
	if !strings.Contains(cancelled.Header().Get("Location"), "feishu=failed&request=") {
		t.Fatal("pending grant resurrected")
	}
	f.complete(t, f.begin(t))
	f.provider.mu.Lock()
	f.provider.failRefresh = true
	f.provider.mu.Unlock()
	f.db.ORM.Table("feishu_connections").Where("user_id=?", "feishu-user").
		Update("expires_at", time.Now().Add(-time.Minute))
	feishuRequire(t, f.request("POST", root+"/documents", f.cookie, input), 409)
	f.provider.mu.Lock()
	calls = f.provider.calls
	f.provider.mu.Unlock()
	feishuRequire(t, f.request("POST", root+"/documents", f.cookie, input), 409)
	f.provider.mu.Lock()
	if f.provider.calls != calls {
		t.Fatal("uncertain refresh was replayed")
	}
	f.provider.mu.Unlock()
	f.db.ORM.Table("agent_runs").Where("user_id=?", "feishu-user").Count(&count)
	if count != 0 {
		t.Fatal("import unexpectedly started an Agent")
	}
	testPluginManagement(t, f)
	testGuidedFeishu(t, f)
}

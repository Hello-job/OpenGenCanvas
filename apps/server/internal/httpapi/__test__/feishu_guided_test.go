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
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/httpapi"
	integrationsapi "opengencanvas.local/server/internal/httpapi/integrations"
	"opengencanvas.local/server/internal/integrations/feishu"
)

func (p *feishuProvider) accountRequest(r *http.Request) (*http.Response, error) {
	if err := r.ParseForm(); err != nil {
		return nil, err
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	body := map[string]any{}
	switch r.URL.Path {
	case "/oauth/v1/app/registration":
		if r.Form.Get("action") == "begin" {
			if r.Form.Get("archetype") != "PersonalAgent" || r.Form.Get("auth_method") != "client_secret" {
				return nil, fmt.Errorf("registration protocol mismatch")
			}
			p.appBegins++
			body = map[string]any{"device_code": "private-registration-code", "user_code": "public-user-code",
				"expire_in": 600, "interval": 5}
		} else {
			if r.Form.Get("device_code") != "private-registration-code" {
				return nil, fmt.Errorf("incorrect device code")
			}
			p.appPolls++
			if p.pendingApplications > 0 {
				p.pendingApplications--
				body = map[string]any{"error": "authorization_pending"}
			} else {
				body = map[string]any{"client_id": "cli_guided", "client_secret": "private-guided-secret",
					"user_info": map[string]any{"open_id": "ou_test_user", "tenant_brand": "feishu"}}
			}
		}
	case "/oauth/v1/device_authorization":
		id, secret, ok := r.BasicAuth()
		expected := p.expectedScopes
		if expected == "" {
			expected = feishu.RequestedScopes
		}
		if !ok || id != "cli_guided" || secret != "private-guided-secret" ||
			r.Form.Get("scope") != expected {
			return nil, fmt.Errorf("authorization credentials/scopes mismatch")
		}
		p.authBegins++
		body = map[string]any{"device_code": "private-device-code", "user_code": "public-auth-code",
			"verification_uri_complete": "https://accounts.feishu.cn/device?user_code=public-auth-code",
			"expires_in":                600, "interval": 5}
	case "/oauth/v3/token":
		if r.Form.Get("client_id") != "cli_guided" || r.Form.Get("client_secret") != "private-guided-secret" {
			return nil, fmt.Errorf("guided token app mismatch")
		}
		if r.Form.Get("grant_type") == "refresh_token" {
			p.refreshes++
			if p.failRefresh {
				return nil, fmt.Errorf("unknown refresh result")
			}
		} else {
			if r.Form.Get("device_code") != "private-device-code" {
				return nil, fmt.Errorf("incorrect auth device code")
			}
			p.authPolls++
			if p.pendingAuthorizations > 0 {
				p.pendingAuthorizations--
				body = map[string]any{"error": "authorization_pending"}
				break
			}
		}
		scopes := feishu.RequestedScopes
		if p.authorizedScopes != "" {
			scopes = p.authorizedScopes
		}
		if p.legacyFirstAuthorization && p.authPolls == 1 {
			scopes = feishu.Scopes
		}
		body = map[string]any{"access_token": "private-access-token", "refresh_token": "private-refresh-token",
			"token_type": "Bearer", "expires_in": 7200, "scope": scopes}
	default:
		return nil, fmt.Errorf("unexpected account endpoint")
	}
	block, entered := p.setupBlock, p.setupEntered
	if r.Form.Get("action") == "poll" && block != nil {
		p.mu.Unlock()
		select {
		case entered <- struct{}{}:
		default:
		}
		select {
		case <-block:
		case <-r.Context().Done():
			p.mu.Lock()
			return nil, r.Context().Err()
		}
		p.mu.Lock()
	}
	raw, err := json.Marshal(body)
	status := 200
	if body["error"] != nil {
		status = 400
	}
	return &http.Response{StatusCode: status, Body: io.NopCloser(bytes.NewReader(raw)),
		Header: http.Header{"Content-Type": []string{"application/json"}}, Request: r}, err
}

func guidedView(t *testing.T, response *httptest.ResponseRecorder) feishu.SetupView {
	t.Helper()
	feishuRequire(t, response, 200)
	var view feishu.SetupView
	if err := json.Unmarshal(response.Body.Bytes(), &view); err != nil {
		t.Fatal(err)
	}
	return view
}
func setupInput(id, step string) map[string]string {
	return map[string]string{"requestId": id, "step": step}
}
func (f *feishuFixture) pollGuided(t *testing.T, id string) feishu.SetupView {
	t.Helper()
	if err := f.db.ORM.Table("feishu_setup_requests").Where("request_id=?", id).
		Update("next_poll_at", time.Now().Add(-time.Second)).Error; err != nil {
		t.Fatal(err)
	}
	return guidedView(t, f.request("POST", "/api/v1/integrations/feishu/setup/"+id+"/poll", f.cookie, map[string]any{}))
}

func testGuidedFeishu(t *testing.T, f *feishuFixture) {
	t.Helper()
	if err := f.service.Disconnect(context.Background(), "feishu-user"); err != nil {
		t.Fatal(err)
	}
	f.provider.mu.Lock()
	f.provider.failRefresh = false
	f.provider.pendingApplications = 1
	f.provider.pendingAuthorizations = 1
	f.provider.mu.Unlock()
	// No platform App ID or Secret is configured for this service.
	key := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{8}, 32))
	service, err := feishu.New(f.db.ORM, f.files, feishu.Config{EncryptionKey: key}, f.provider)
	if err != nil {
		t.Fatal(err)
	}
	f.service = service
	f.router = httpapi.New(func(context.Context) error { return nil },
		slog.New(slog.NewJSONHandler(io.Discard, nil)), f.accounts)
	integrationsapi.Register(f.router, f.accounts, service)
	resetFeishuLimit(t, f)
	root := "/api/v1/integrations/feishu"
	status, err := service.Status(context.Background(), "feishu-user", f.cookie)
	if err != nil || !status.Available || status.HasApplication {
		t.Fatal("guided setup still requires manual credentials")
	}
	id := "55555555-5555-4555-8555-555555555555"
	view := guidedView(t, f.request("POST", root+"/setup", f.cookie, setupInput(id, "application")))
	if view.Step != "application" ||
		!strings.HasPrefix(view.VerificationURL, "https://open.feishu.cn/page/cli?user_code=") {
		t.Fatal("application creation page missing")
	}
	guidedView(t, f.request("POST", root+"/setup", f.cookie, setupInput(id, "application")))
	f.provider.mu.Lock()
	if f.provider.appBegins != 1 {
		t.Fatal("begin retry registered a second application request")
	}
	f.provider.mu.Unlock()
	feishuRequire(t, f.request("POST", root+"/setup/"+id+"/poll", f.other, map[string]any{}), 400)
	_, secondSession, err := f.accounts.Login(context.Background(),
		"feishu-user@example.test", "Feishu fixture password 123!")
	if err != nil {
		t.Fatal(err)
	}
	feishuRequire(t, f.request("POST", root+"/setup/"+id+"/poll", secondSession, map[string]any{}), 400)
	immediate := guidedView(t, f.request("POST", root+"/setup/"+id+"/poll", f.cookie, map[string]any{}))
	if immediate.State != "pending" {
		t.Fatal("poll interval not enforced")
	}
	var payload string
	f.db.ORM.Table("feishu_setup_requests").Select("payload").Where("request_id=?", id).Scan(&payload)
	if payload == "" || strings.Contains(payload, "private-registration-code") {
		t.Fatal("device code not encrypted")
	}
	if f.pollGuided(t, id).State != "pending" {
		t.Fatal("provider pending response not supported")
	}
	if f.pollGuided(t, id).State != "complete" {
		t.Fatal("application not saved")
	}
	var app string
	f.db.ORM.Table("feishu_connections").Select("application").Where("user_id=?", "feishu-user").Scan(&app)
	if app == "" || strings.Contains(app, "private-guided-secret") {
		t.Fatal("application secret not encrypted")
	}
	status, err = service.Status(context.Background(), "feishu-user", f.cookie)
	if err != nil || !status.HasApplication || status.State == "connected" {
		t.Fatal("application creation claimed user authorization")
	}
	// Historical completion is an idempotent receipt, even though the connection version advanced.
	if f.pollGuided(t, id).State != "complete" {
		t.Fatal("completion receipt not replayable")
	}
	authID := "66666666-6666-4666-8666-666666666666"
	guidedView(t, f.request("POST", root+"/setup", f.cookie, setupInput(authID, "authorization")))
	if f.pollGuided(t, authID).State != "pending" {
		t.Fatal("authorization pending response not supported")
	}
	if f.pollGuided(t, authID).State != "complete" {
		t.Fatal("user authorization did not complete")
	}
	status, err = service.Status(context.Background(), "feishu-user", f.cookie)
	if err != nil || status.State != "connected" || status.DisplayName != "飞书测试账号" {
		t.Fatal("authorized identity missing")
	}
	// The v3 refresh uses this user's encrypted application, independent of server configuration.
	f.db.ORM.Table("feishu_connections").Where("user_id=?", "feishu-user").
		Update("expires_at", time.Now().Add(-time.Minute))
	f.provider.mu.Lock()
	beforeRefresh := f.provider.refreshes
	f.provider.mu.Unlock()
	imported := f.request("POST", root+"/documents", f.cookie, map[string]string{
		"requestId": "77777777-7777-4777-8777-777777777777", "url": "https://tenant.feishu.cn/docx/document123"})
	feishuRequire(t, imported, 200)
	if !strings.Contains(imported.Body.String(), "document123") {
		t.Fatal("guided snapshot missing source")
	}
	f.provider.mu.Lock()
	if f.provider.refreshes != beforeRefresh+1 {
		t.Fatal("guided grant refresh did not use v3")
	}
	f.provider.mu.Unlock()
	testFeishuSelections(t, f)
	// Expiry is terminal and leaves no device code available for replay.
	expiredID := "88888888-8888-4888-8888-888888888888"
	guidedView(t, f.request("POST", root+"/setup", f.cookie, setupInput(expiredID, "authorization")))
	f.db.ORM.Table("feishu_setup_requests").Where("request_id=?", expiredID).
		Update("expires_at", time.Now().Add(-time.Second))
	expired := f.pollGuided(t, expiredID)
	if expired.State != "failed" || expired.ErrorCode != "feishu_setup_expired" {
		t.Fatal("expiry was not terminal")
	}
	// A cancellation while application polling is in flight prevents secret persistence.
	appID := "99999999-9999-4999-8999-999999999999"
	guidedView(t, f.request("POST", root+"/setup", f.cookie, setupInput(appID, "application")))
	f.provider.mu.Lock()
	f.provider.setupBlock, f.provider.setupEntered = make(chan struct{}), make(chan struct{}, 1)
	block, entered := f.provider.setupBlock, f.provider.setupEntered
	f.provider.mu.Unlock()
	f.db.ORM.Table("feishu_setup_requests").Where("request_id=?", appID).
		Update("next_poll_at", time.Now().Add(-time.Second))
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- f.request("POST", root+"/setup/"+appID+"/poll", f.cookie, map[string]any{}) }()
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		t.Fatal("poll did not start")
	}
	duplicate := guidedView(t, f.request("POST", root+"/setup/"+appID+"/poll", f.cookie, map[string]any{}))
	if duplicate.State != "pending" {
		t.Fatal("concurrent poll did not preserve in-flight state")
	}
	feishuRequire(t, f.request("DELETE", root+"/setup/"+appID, f.cookie, map[string]any{}), 204)
	close(block)
	feishuRequire(t, <-done, 409)
	f.provider.mu.Lock()
	f.provider.setupBlock, f.provider.setupEntered = nil, nil
	f.provider.mu.Unlock()
	feishuRequire(t, f.request("DELETE", root, f.cookie, map[string]any{}), 204)
	status, err = service.Status(context.Background(), "feishu-user", f.cookie)
	if err != nil || status.State != "disconnected" || status.HasApplication {
		t.Fatal("disconnect retained application access")
	}
	testFeishuFullPermissions(t, f)
}

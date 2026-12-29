package httpapitest

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
)

func TestGoogleHTTPIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	db, err := database.Open(t.Context(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := database.Migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	s := auth.New(db.ORM, "https://opengencanvas.example", nil)
	clientID := "123456789-http-test.apps.googleusercontent.com"
	if err := s.ConfigureGoogle(clientID); err != nil {
		t.Fatal(err)
	}
	password := "Google HTTP integration password 123!"
	hash, err := auth.HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	owner := auth.User{ID: "google-http-owner", Email: "google-http@example.test", PasswordHash: hash, Role: "user"}
	if err := db.ORM.Create(&owner).Error; err != nil {
		t.Fatal(err)
	}
	_, session, err := s.Login(t.Context(), owner.Email, password)
	if err != nil {
		t.Fatal(err)
	}
	ready := func(ctx context.Context) error { return database.Ready(ctx, db) }
	router := httpapi.New(ready, slog.New(slog.NewTextHandler(io.Discard, nil)), s)
	request := func(method, path, body, challenge string, logged, csrf bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.RemoteAddr = "192.0.2.15:1234"
		if logged {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: session})
		}
		if challenge != "" {
			req.AddCookie(&http.Cookie{Name: "opengencanvas_google_challenge", Value: challenge})
		}
		if csrf {
			req.Header.Set("Origin", s.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}
	expect := func(w *httptest.ResponseRecorder, status int) {
		t.Helper()
		if w.Code != status {
			t.Fatalf("status %d wanted %d: %s", w.Code, status, w.Body.String())
		}
	}
	options := request("GET", "/api/v1/auth/options", "", "", false, false)
	expect(options, 200)
	if !strings.Contains(options.Body.String(), clientID) ||
		!strings.Contains(options.Body.String(), `"registrationEnabled":false`) {
		t.Fatal("wrong public options")
	}
	expect(request("POST", "/api/v1/auth/google/challenge", `{"intent":"login"}`, "", false, false), 403)
	expect(request("POST", "/api/v1/auth/google/challenge", `{"intent":"bind"}`, "", false, true), 401)
	expect(request("GET", "/api/v1/auth/google/link", "", "", false, false), 401)
	expect(request("DELETE", "/api/v1/auth/google/link", `{}`, "", true, false), 403)
	challenge := request("POST", "/api/v1/auth/google/challenge", `{"intent":"bind"}`, "", true, true)
	expect(challenge, 200)
	var result struct {
		Nonce string `json:"nonce"`
	}
	if err := json.Unmarshal(challenge.Body.Bytes(), &result); err != nil || len(result.Nonce) != 43 {
		t.Fatal("missing nonce")
	}
	cookies := challenge.Result().Cookies()
	if len(cookies) != 1 || !cookies[0].HttpOnly || !cookies[0].Secure ||
		cookies[0].Path != "/api/v1/auth" || cookies[0].SameSite != http.SameSiteLaxMode {
		t.Fatal("unsafe challenge cookie")
	}
	credential := "private-credential-must-not-appear-in-errors"
	body := `{"credential":"` + credential + `"}`
	failure := request("POST", "/api/v1/auth/google/link", body, cookies[0].Value, true, true)
	expect(failure, 401)
	if strings.Contains(failure.Body.String(), credential) {
		t.Fatal("credential leaked")
	}
	expect(request("POST", "/api/v1/auth/logout", `{}`, cookies[0].Value, true, true), 204)
	failure = request("POST", "/api/v1/auth/google/login", body, cookies[0].Value, false, true)
	expect(failure, 400)
	if err := s.ConfigureGoogle(""); err != nil {
		t.Fatal(err)
	}
	expect(request("POST", "/api/v1/auth/google/challenge", `{"intent":"login"}`, "", false, true), 503)
}

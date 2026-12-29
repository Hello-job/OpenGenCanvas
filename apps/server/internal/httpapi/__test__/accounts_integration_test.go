package httpapitest

import (
	"context"
	"encoding/json"
	"errors"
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

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
)

type captureMail struct{ to, url string }

func (m *captureMail) SendReset(_ context.Context, to, url string) error {
	m.to = to
	m.url = url
	return nil
}

func TestAccountsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("account tests require an isolated opengencanvas_auth_test_* database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	s := auth.New(db.ORM, "http://127.0.0.1:3030", nil)
	r := httpapi.New(
		func(ctx context.Context) error { return database.Ready(ctx, db) },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		s,
	)
	password := "Integration password 123!"
	request := func(method, path, body, raw string, csrf bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.RemoteAddr = "192.0.2.1:1234"
		if raw != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: raw})
		}
		if csrf {
			req.Header.Set("Origin", s.PublicURL)
			req.Header.Set("X-OpenGenCanvas-Request", "1")
			req.Header.Set("Content-Type", "application/json")
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}
	expect := func(w *httptest.ResponseRecorder, want int) {
		t.Helper()
		if w.Code != want {
			t.Fatalf("got %d want %d body=%s", w.Code, want, w.Body.String())
		}
	}
	login := func(email string) (auth.User, string) {
		t.Helper()
		u, raw, e := s.Login(ctx, email, password)
		if e != nil {
			t.Fatal(e)
		}
		return u, raw
	}
	resetLink := func(link string) {
		t.Helper()
		u, e := url.Parse(link)
		if e != nil {
			t.Fatal(e)
		}
		q, _ := url.ParseQuery(u.Fragment)
		if e := s.ResetPassword(ctx, q.Get("token"), password); e != nil {
			t.Fatal(e)
		}
	}
	var initErrors [2]error
	var wg sync.WaitGroup
	for i, email := range []string{"admin@example.com", "racing-admin@example.com"} {
		wg.Add(1)
		go func(i int, email string) { defer wg.Done(); initErrors[i] = s.InitAdmin(ctx, email, password) }(i, email)
	}
	wg.Wait()
	successful := 0
	email := "admin@example.com"
	for i, e := range initErrors {
		if e == nil {
			successful++
			if i == 1 {
				email = "racing-admin@example.com"
			}
		} else if !errors.Is(e, auth.ErrConflict) {
			t.Fatal(e)
		}
	}
	if successful != 1 {
		t.Fatal("bootstrap must admit exactly one administrator")
	}
	admin, adminToken := login(email)
	t.Run("bootstrap and transport", func(t *testing.T) {
		expect(request("GET", "/api/v1/admin/users", "", "", false), 401)
		expect(request("POST", "/api/v1/auth/login", `{"email":"`+email+`","password":"`+password+`"}`, "", false), 403)
		expect(request("POST", "/api/v1/auth/login", `{"email":"`+email+`","password":"`+password+`","role":"admin"}`, "", true), 400)
		w := request("POST", "/api/v1/auth/login", `{"email":"`+email+`","password":"`+password+`"}`, "", true)
		expect(w, 200)
		if strings.Contains(w.Body.String(), "password") || strings.Contains(w.Body.String(), "Hash") {
			t.Fatal("password material leaked")
		}
		cookies := w.Result().Cookies()
		if len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteLaxMode || cookies[0].Path != "/" {
			t.Fatal("unsafe session cookie")
		}
		var n int64
		db.ORM.Model(&auth.Session{}).Where("token_hash = ?", cookies[0].Value).Count(&n)
		if n != 0 {
			t.Fatal("raw session stored")
		}
		expect(request("POST", "/api/v1/auth/login", `{"email":"missing@example.com","password":"invalid password"}`, "", true), 401)
		expect(request("POST", "/api/v1/auth/login", `{"email":"`+email+`","password":"wrong password"}`, "", true), 401)
		opts := request("GET", "/api/v1/auth/options", "", "", false)
		expect(opts, 200)
		if strings.Contains(opts.Body.String(), "true") {
			t.Fatal("SMTP/signup should be off")
		}
		expect(request("POST", "/api/v1/auth/forgot-password", `{"email":"missing@example.com"}`, "", true), 202)
	})
	var user auth.User
	var userToken string
	t.Run("provision and one-time setup", func(t *testing.T) {
		w := request("POST", "/api/v1/admin/users", `{"email":"user@example.com"}`, adminToken, true)
		expect(w, 201)
		var created struct {
			User     auth.User `json:"user"`
			SetupURL string    `json:"setupUrl"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
			t.Fatal(err)
		}
		user = created.User
		parsed, _ := url.Parse(created.SetupURL)
		fragment, _ := url.ParseQuery(parsed.Fragment)
		raw := fragment.Get("token")
		errs := make(chan error, 2)
		for range 2 {
			go func() { errs <- s.ResetPassword(ctx, raw, password) }()
		}
		one, two := <-errs, <-errs
		if (one == nil) == (two == nil) {
			t.Fatal("concurrent reset was not one-time")
		}
		if one != nil && !errors.Is(one, auth.ErrToken) || two != nil && !errors.Is(two, auth.ErrToken) {
			t.Fatal(one, two)
		}
		user, userToken = login(user.Email)
		if user.EmailVerified {
			t.Fatal("manual link must not verify email ownership")
		}
		if _, _, err := s.CreateUser(ctx, admin.ID, "USER@example.com"); !errors.Is(err, auth.ErrConflict) {
			t.Fatal("email uniqueness failed", err)
		}
	})
	t.Run("independent admin origin", func(t *testing.T) {
		testAdminPortOrigin(t, r, s, adminToken, userToken)
	})
	t.Run("permission boundaries and isolation", func(t *testing.T) {
		expect(request("GET", "/api/v1/admin/users", "", userToken, false), 403)
		expect(request("POST", "/api/v1/admin/users", `{"email":"rogue@example.com"}`, userToken, true), 403)
		expect(request("PATCH", "/api/v1/admin/users/"+user.ID, `{"version":1,"role":"admin"}`, userToken, true), 403)
		expect(request("GET", "/api/v1/auth/me", "", "fake-admin", false), 401)
		for raw, id := range map[string]string{adminToken: admin.ID, userToken: user.ID} {
			w := request("GET", "/api/v1/auth/me", "", raw, false)
			expect(w, 200)
			var u auth.User
			_ = json.Unmarshal(w.Body.Bytes(), &u)
			if u.ID != id {
				t.Fatal("cross-session identity leak")
			}
		}
		for _, body := range []string{`{"version":1,"role":"user"}`, `{"version":1,"disabled":true}`} {
			w := request("PATCH", "/api/v1/admin/users/"+admin.ID, body, adminToken, true)
			expect(w, 409)
			if !strings.Contains(w.Body.String(), auth.ErrLastAdmin.Error()) {
				t.Fatal("last administrator guard did not run")
			}
		}
	})
	t.Run("versioned permission edits and session revocation", func(t *testing.T) {
		second, setupURL, err := s.CreateUser(ctx, admin.ID, "second-admin@example.com")
		if err != nil {
			t.Fatal(err)
		}
		resetLink(setupURL)
		promote := `{"version":1,"role":"admin"}`
		expect(request("PATCH", "/api/v1/admin/users/"+second.ID, promote, adminToken, true), 204)
		_, secondToken := login(second.Email)
		readUser := func(raw string) auth.User {
			t.Helper()
			w := request("GET", "/api/v1/admin/users", "", raw, false)
			expect(w, 200)
			var list struct{ Users []auth.User }
			if err := json.Unmarshal(w.Body.Bytes(), &list); err != nil {
				t.Fatal(err)
			}
			for _, row := range list.Users {
				if row.ID == user.ID {
					return row
				}
			}
			t.Fatal("account missing from admin list")
			return auth.User{}
		}
		if first, other := readUser(adminToken), readUser(secondToken); first.PermissionVersion != 1 ||
			other.PermissionVersion != first.PermissionVersion || first.Disabled || first.Role != "user" {
			t.Fatal("administrators did not read the same original permissions")
		}
		path := "/api/v1/admin/users/" + user.ID
		for _, body := range []string{`{"disabled":true}`, `{"version":1}`, `{"version":1,"role":"owner"}`} {
			expect(request("PATCH", path, body, adminToken, true), 400)
		}
		expect(request("PATCH", path, `{"version":1,"disabled":true}`, secondToken, true), 204)
		stale := request("PATCH", path, `{"version":1,"role":"admin","disabled":false}`, adminToken, true)
		expect(stale, 409)
		if !strings.Contains(stale.Body.String(), auth.ErrUserVersion.Error()) {
			t.Fatal("stale account version should return account_version_conflict")
		}
		if stored := readUser(adminToken); !stored.Disabled || stored.Role != "user" || stored.PermissionVersion != 2 {
			t.Fatal("stale edit changed permissions or version")
		}
		expect(request("GET", "/api/v1/auth/me", "", userToken, false), 401)
		if _, _, err := s.Login(ctx, user.Email, password); !errors.Is(err, auth.ErrCredentials) {
			t.Fatal("disabled account logged in")
		}
		expect(request("PATCH", path, `{"version":2,"role":"admin"}`, adminToken, true), 204)
		expect(request("PATCH", path, `{"version":3,"role":"admin"}`, adminToken, true), 204)
		stored := readUser(secondToken)
		if !stored.Disabled || stored.Role != "admin" || stored.PermissionVersion != 3 {
			t.Fatal("role-only edit changed disabled state or no-op changed version")
		}
		expect(request("PATCH", path, `{"version":2,"role":"user","disabled":false}`, secondToken, true), 409)
		expect(request("PATCH", path, `{"version":3,"disabled":false}`, secondToken, true), 204)
		_, userToken = login(user.Email)
		expect(request("GET", "/api/v1/admin/users", "", userToken, false), 200)
		expect(request("PATCH", path, `{"version":4,"role":"user"}`, adminToken, true), 204)
		expect(request("GET", "/api/v1/admin/users", "", userToken, false), 401)
		_, userToken = login(user.Email)
		expect(request("GET", "/api/v1/admin/users", "", userToken, false), 403)
	})
	t.Run("admin recovery and password reset", func(t *testing.T) {
		w := request("POST", "/api/v1/admin/users/"+user.ID+"/reset-password", `{}`, adminToken, true)
		expect(w, 200)
		expect(request("GET", "/api/v1/auth/me", "", userToken, false), 401)
		var link struct {
			SetupURL string `json:"setupUrl"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &link)
		resetLink(link.SetupURL)
		if err := s.RecoverAdmin(ctx, user.Email, password); !errors.Is(err, auth.ErrInvalid) {
			t.Fatal("recovery must not promote user", err)
		}
		if err := s.RecoverAdmin(ctx, email, password); err != nil {
			t.Fatal(err)
		}
		expect(request("GET", "/api/v1/auth/me", "", adminToken, false), 401)
		admin, adminToken = login(email)
	})
	t.Run("SMTP recovery and expiration", func(t *testing.T) {
		capture := &captureMail{}
		s.Mailer = capture
		expect(request("GET", "/api/v1/auth/options", "", "", false), 200)
		expect(request("POST", "/api/v1/auth/forgot-password", `{"email":"user@example.com"}`, "", true), 202)
		if capture.to != user.Email || capture.url == "" {
			t.Fatal("reset mail missing")
		}
		resetLink(capture.url)
		user, userToken = login(user.Email)
		if !user.EmailVerified {
			t.Fatal("mailed reset should verify address")
		}
		if err := s.ForgotPassword(ctx, user.Email); err != nil {
			t.Fatal(err)
		}
		db.ORM.Model(&auth.PasswordToken{}).Where("user_id = ?", user.ID).Update("expires_at", time.Now().Add(-time.Minute))
		p, _ := url.Parse(capture.url)
		q, _ := url.ParseQuery(p.Fragment)
		if err := s.ResetPassword(ctx, q.Get("token"), password); !errors.Is(err, auth.ErrToken) {
			t.Fatal("expired reset accepted", err)
		}
		db.ORM.Model(&auth.Session{}).Where("user_id = ?", user.ID).Update("expires_at", time.Now().Add(-time.Minute))
		expect(request("GET", "/api/v1/auth/me", "", userToken, false), 401)
		s.Mailer = nil
	})
	t.Run("change password and logout", func(t *testing.T) {
		_, userToken = login(user.Email)
		_, other := login(user.Email)
		expect(request("POST", "/api/v1/auth/password", `{"currentPassword":"`+password+`","password":"Another new password!"}`, userToken, true), 204)
		expect(request("GET", "/api/v1/auth/me", "", other, false), 401)
		if _, _, err := s.Login(ctx, user.Email, password); !errors.Is(err, auth.ErrCredentials) {
			t.Fatal("old password still works")
		}
		_, raw, err := s.Login(ctx, user.Email, "Another new password!")
		if err != nil {
			t.Fatal(err)
		}
		expect(request("POST", "/api/v1/auth/logout", `{}`, raw, true), 204)
		expect(request("GET", "/api/v1/auth/me", "", raw, false), 401)
	})
	t.Run("shared database rate limit", func(t *testing.T) {
		s2 := auth.New(db.ORM, s.PublicURL, nil)
		for range 3 {
			if err := s.Limit(ctx, "test-limit", 3, time.Minute); err != nil {
				t.Fatal(err)
			}
		}
		if !errors.Is(s2.Limit(ctx, "test-limit", 3, time.Minute), auth.ErrLimited) {
			t.Fatal("limit not shared across instances")
		}
	})
}

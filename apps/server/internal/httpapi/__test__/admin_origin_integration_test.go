package httpapitest

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/auth"
)

func testAdminPortOrigin(t *testing.T, router http.Handler, accounts *auth.Service, adminToken, userToken string) {
	t.Helper()
	const origin = "http://127.0.0.1:3031"
	send := func(source, token, header, email string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/v1/admin/users", strings.NewReader(`{"email":"`+email+`"}`))
		req.Header.Set("Origin", source)
		req.Header.Set("X-OpenGenCanvas-Request", header)
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}
	if w := send(origin, adminToken, "1", "unconfigured@example.test"); w.Code != 403 {
		t.Fatal("unconfigured origin accepted", w.Code)
	}
	accounts.AdminPublicURL = origin
	t.Cleanup(func() { accounts.AdminPublicURL = "" })
	for _, tc := range []struct {
		origin, token, header string
		status                int
	}{
		{origin, adminToken, "1", 201},
		{origin, userToken, "1", 403},
		{origin, "", "1", 401},
		{origin, adminToken, "", 403},
		{"", adminToken, "1", 403},
		{"http://127.0.0.1:3032", adminToken, "1", 403},
		{"http://127.0.0.1:3031.evil.test", adminToken, "1", 403},
		{"https://evil.test", adminToken, "1", 403},
	} {
		w := send(tc.origin, tc.token, tc.header, "port-check@example.test")
		if w.Code != tc.status {
			t.Fatalf("source %q: got %d want %d", tc.origin, w.Code, tc.status)
		}
		if w.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Fatal("unexpected CORS grant")
		}
	}
	req := httptest.NewRequest("GET", "/api/v1/admin/users", nil)
	req.AddCookie(&http.Cookie{Name: sessionCookie, Value: adminToken})
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "port-check@example.test") {
		t.Fatal("admin write did not persist")
	}
}

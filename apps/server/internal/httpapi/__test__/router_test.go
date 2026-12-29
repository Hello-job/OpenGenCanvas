package httpapitest

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/httpapi"
)

func TestHealthAndFailClosedRoutes(t *testing.T) {
	for _, healthy := range []bool{true, false} {
		r := httpapi.New(func(context.Context) error {
			if !healthy {
				return errors.New("secret database credentials")
			}
			return nil
		}, slog.New(slog.NewTextHandler(io.Discard, nil)))
		for path, want := range map[string]int{"/healthz": 200, "/api/v1/system/status": 200, "/api/v1/admin/users": 404} {
			if !healthy && path == "/api/v1/system/status" {
				want = 503
			}
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
			if w.Code != want {
				t.Fatalf("%s: got %d want %d", path, w.Code, want)
			}
			if strings.Contains(w.Body.String(), "secret") {
				t.Fatal("internal error exposed")
			}
			if w.Header().Get("X-Request-ID") == "" {
				t.Fatal("missing request ID")
			}
		}
	}
}

func TestRecoveryDoesNotLogCredentials(t *testing.T) {
	var output bytes.Buffer
	r := httpapi.New(func(context.Context) error { return nil }, slog.New(slog.NewJSONHandler(&output, nil)))
	r.GET("/panic", func(c *gin.Context) { panic("private-password") })
	req := httptest.NewRequest("GET", "/panic", nil)
	req.Header.Set("Cookie", "opengencanvas_session=private-cookie")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != 500 || strings.Contains(output.String(), "private-") || strings.Contains(w.Body.String(), "private-") {
		t.Fatal("recovery exposed credentials")
	}
}

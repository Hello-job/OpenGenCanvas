package httpapitest

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"opengencanvas.local/server/internal/credits"
)

// Model an explicit approval only for scenarios expecting successful acceptance.
// Conflict scenarios receive the untouched first response.
func approveTestSubmission(
	t *testing.T, handler http.Handler, req *http.Request, raw []byte, first *httptest.ResponseRecorder,
) *httptest.ResponseRecorder {
	t.Helper()
	var challenge struct {
		Error        string
		Message      string
		Confirmation credits.ConfirmationRequired
	}
	if json.Unmarshal(first.Body.Bytes(), &challenge) != nil || challenge.Error != "credit_confirmation_required" {
		return first
	}
	if req.Header.Get("X-OpenGenCanvas-Credit-Confirmation") == "" && challenge.Message != "请更新客户端并重新确认积分" {
		t.Fatal("missing upgrade guidance for legacy submission")
	}
	if challenge.Confirmation.Amount <= 0 || challenge.Confirmation.Count < 1 || challenge.Confirmation.ID == "" {
		t.Fatal("invalid confirmation", first.Body.String())
	}
	next := req.Clone(req.Context())
	next.Body = io.NopCloser(bytes.NewReader(raw))
	next.Header.Set("X-OpenGenCanvas-Credit-Confirmation", challenge.Confirmation.ID)
	out := httptest.NewRecorder()
	handler.ServeHTTP(out, next)
	return out
}

type approvedSubmission struct {
	body any
	id   string
}

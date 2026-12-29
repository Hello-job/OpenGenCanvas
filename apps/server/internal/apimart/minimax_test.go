package apimart

import (
	"errors"
	"io"
	"net/http"
	"opengencanvas.local/server/internal/models"
	"strings"
	"testing"
)

func TestMiniMaxCloneRequiresExplicitConfirmation(t *testing.T) {
	for _, test := range []struct {
		name, body, code string
		uncertain        bool
	}{
		{"confirmed", `{"base_resp":{"status_code":0}}`, "", false},
		{"missing status", `{"base_resp":{}}`, "upstream_invalid_response", true},
		{"missing envelope", `{}`, "upstream_invalid_response", true},
		{"rejected", `{"base_resp":{"status_code":2013,"status_msg":"private provider details"}}`, "upstream_invalid_input", false},
		{"server timeout", `{"base_resp":{"status_code":1001}}`, "upstream_unavailable", true},
	} {
		t.Run(test.name, func(t *testing.T) {
			calls := 0
			client := &Client{HTTP: &http.Client{Transport: roundTrip(func(req *http.Request) (*http.Response, error) {
				calls++
				raw, _ := io.ReadAll(req.Body)
				if strings.Contains(string(raw), `"text"`) || strings.Contains(string(raw), `"model"`) {
					t.Fatal("clone implicitly generated a preview")
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(test.body)), Header: make(http.Header)}, nil
			})}}
			e := client.MiniMaxClone(t.Context(), models.RuntimeConnection{BaseURL: "https://api.minimax.io/v1", APIKey: "fixture"}, 123456789, "omvFixtureVoice")
			if calls != 1 {
				t.Fatal("unexpected retransmission")
			}
			if test.code == "" {
				if e != nil {
					t.Fatal(e)
				}
				return
			}
			var up *Error
			if !errors.As(e, &up) || up.Code != test.code || up.Uncertain != test.uncertain {
				t.Fatal("incorrect confirmation state", e)
			}
			if strings.Contains(e.Error(), "private provider") {
				t.Fatal("provider body leaked")
			}
		})
	}
}

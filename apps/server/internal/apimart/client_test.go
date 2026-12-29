package apimart

import (
	"context"
	"errors"
	"io"
	"net/http"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
	"strings"
	"testing"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func response(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}
}

func TestDNSFailuresNeverBecomeAmbiguousPaidRequests(t *testing.T) {
	for _, cause := range []error{outbound.ErrDNS, outbound.ErrFakeIP, outbound.ErrBlocked} {
		c := &Client{HTTP: &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) { return nil, cause })}}
		_, e := c.Submit(context.Background(), models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"}, ImageInput{})
		var problem *Error
		if !errors.As(e, &problem) || problem.Code != cause.Error() || problem.Uncertain {
			t.Fatal("DNS failure was hidden or marked submitted", e)
		}
	}
}
func TestProtocol(t *testing.T) {
	conn := models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1", APIKey: "private", Headers: map[string]string{"X-Test": "private-header"}}
	c := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Authorization") != "Bearer private" || r.Header.Get("X-Test") != "private-header" {
			t.Fatal("missing authentication")
		}
		switch r.URL.Path {
		case "/v1/balance":
			return response(200, `{"success":true,"remain_balance":999}`), nil
		case "/v1/images/generations":
			data, _ := io.ReadAll(r.Body)
			if string(data) != `{"model":"seedream-4.5","prompt":"draw","size":"16:9","resolution":"2K","n":1}` {
				t.Fatalf("wrong request %s", data)
			}
			return response(200, `{"code":200,"data":[{"task_id":"task_123","status":"submitted"}]}`), nil
		case "/v1/tasks/task_123":
			return response(200, `{"code":200,"data":{"id":"task_123","status":"completed","progress":100,"result":{"images":[{"url":["https://upload.apimart.ai/output.png"]}]}}}`), nil
		}
		t.Fatal("unexpected path")
		return nil, nil
	})}}
	if e := c.Test(context.Background(), conn); e != nil {
		t.Fatal(e)
	}
	id, e := c.Submit(context.Background(), conn, ImageInput{Model: "seedream-4.5", Prompt: "draw", Size: "16:9", Resolution: "2K", N: 1})
	if e != nil || id != "task_123" {
		t.Fatal(id, e)
	}
	task, e := c.Poll(context.Background(), conn, id)
	if e != nil || task.ImageURL != "https://upload.apimart.ai/output.png" {
		t.Fatal(task, e)
	}
}
func TestSafeErrorsAndAmbiguousSubmission(t *testing.T) {
	for _, tc := range []struct {
		status    int
		body      string
		network   bool
		uncertain bool
		code      string
	}{
		{401, "private message", false, false, "upstream_unauthorized"},
		{402, "private message", false, false, "upstream_insufficient_balance"},
		{429, "private message", false, false, "upstream_rate_limited"},
		{200, `{"error":{"code":429},"data":[{"task_id":"accepted"}]}`, false, true, "upstream_rate_limited"},
		{500, "private message", false, true, "upstream_unavailable"},
		{302, "", false, true, "upstream_unavailable"},
		{200, `{"code":200,"data":[]}`, false, true, "upstream_invalid_response"},
		{200, `{"error":{"code":400,"message":"private"}}`, false, false, "upstream_invalid_input"},
		{0, "", true, true, "upstream_unavailable"},
	} {
		t.Run(tc.code+tc.body, func(t *testing.T) {
			c := &Client{HTTP: &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
				if tc.network {
					return nil, errors.New("private network detail")
				}
				return response(tc.status, tc.body), nil
			})}}
			_, e := c.Submit(context.Background(), models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"}, ImageInput{})
			var p *Error
			if !errors.As(e, &p) || p.Code != tc.code || p.Uncertain != tc.uncertain {
				t.Fatal(e)
			}
		})
	}
	c := &Client{HTTP: &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
		return response(200, `{"success":false,"message":"private"}`), nil
	})}}
	if e := c.Test(context.Background(), models.RuntimeConnection{BaseURL: "https://api.apimart.ai/v1"}); e == nil || e.Error() != "upstream_unauthorized" {
		t.Fatal("false balance authentication accepted")
	}
}
func TestDownloadDoesNotForwardSecrets(t *testing.T) {
	calls := 0
	c := &Client{HTTP: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		calls++
		if len(r.Header) != 0 {
			t.Fatal("headers forwarded to CDN")
		}
		return response(200, "png-bytes"), nil
	})}}
	if _, e := c.Download(context.Background(), "https://cdn.example.com/image?signature=secret"); e != nil {
		t.Fatal(e)
	}
	for _, url := range []string{"http://cdn.example.com/a", "https://127.0.0.1/a", "https://169.254.169.254/a"} {
		if _, e := c.Download(context.Background(), url); e == nil {
			t.Fatal("private download allowed")
		}
	}
	if calls != 1 {
		t.Fatal("blocked request reached transport")
	}
}

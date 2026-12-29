package apimart

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func metasoTemplate(t *testing.T) (models.Template, map[string]any) {
	t.Helper()
	for _, model := range models.Catalog() {
		if model.ID != "metaso:MiniMax-H3" {
			continue
		}
		parameters := map[string]any{}
		for _, field := range model.Fields {
			parameters[field.Key] = field.Default
		}
		return model, parameters
	}
	t.Fatal("missing template")
	return models.Template{}, nil
}

func TestMetasoVideoWireContract(t *testing.T) {
	model, parameters := metasoTemplate(t)
	conn := models.RuntimeConnection{Provider: "metaso", BaseURL: "https://metaso.cn/api/minimax/v2", APIKey: "fixture"}
	client := &Client{HTTP: &http.Client{Transport: roundTrip(func(req *http.Request) (*http.Response, error) {
		if req.Header.Get("Authorization") != "Bearer fixture" {
			t.Fatal("missing authentication")
		}
		switch req.URL.Path {
		case "/api/minimax/v2/video_generation":
			var body map[string]any
			if req.Method != "POST" || json.NewDecoder(req.Body).Decode(&body) != nil {
				t.Fatal("wrong create request")
			}
			content := body["content"].([]any)
			if body["model"] != "MiniMax-H3" || body["prompt"] != nil || body["context_ir_enabled"] != false ||
				body["fast_mode"] != false || len(content) != 2 || content[0].(map[string]any)["text"] != "draw" ||
				content[1].(map[string]any)["role"] != "reference_image" {
				t.Fatal("wrong H3 request", body)
			}
			return response(200, `{"task_id":"h3_fixture"}`), nil
		case "/api/minimax/v2/query/video_generation/h3_fixture":
			return response(200, `{"task":{"id":"h3_fixture","status":"succeeded",`+
				`"content":{"url":"https://cdn.example.com/video.mp4"}}}`), nil
		case "/api/minimax/v2/credits/balance":
			if req.Method != "GET" {
				t.Fatal("balance check must be read-only")
			}
			return response(200, `{"balance":0}`), nil
		default:
			t.Fatal("unexpected endpoint", req.URL.Path)
			return nil, nil
		}
	})}}
	if err := client.Test(t.Context(), conn); err != nil {
		t.Fatal(err)
	}
	id, err := client.SubmitMedia(t.Context(), conn, model.UpstreamModel, "draw", parameters,
		[]string{"data:image/png;base64,fixture"}, nil, *model.Execution)
	if err != nil || id != "h3_fixture" {
		t.Fatal("create failed", err)
	}
	task, err := client.PollVideo(t.Context(), conn, id)
	if err != nil || task.Status != "completed" || task.ImageURL != "https://cdn.example.com/video.mp4" {
		t.Fatal("result failed", task, err)
	}
}

func TestMetasoAmbiguousSubmission(t *testing.T) {
	model, parameters := metasoTemplate(t)
	for _, test := range []struct {
		status    int
		body      string
		uncertain bool
	}{
		{200, `{}`, true}, {200, `{"task_id":"../unsafe"}`, true},
		{200, `{"error":{"http_code":"401"}}`, false}, {200, `{"error":{}}`, true},
		{500, `{}`, true}, {401, `{}`, false}, {402, `{}`, false}, {429, `{}`, false},
	} {
		client := &Client{HTTP: &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
			return response(test.status, test.body), nil
		})}}
		_, err := client.SubmitMedia(t.Context(), models.RuntimeConnection{
			Provider: "metaso", BaseURL: "https://metaso.cn/api/minimax/v2",
		}, model.UpstreamModel, "draw", parameters, nil, nil, *model.Execution)
		var problem *Error
		if !errors.As(err, &problem) || problem.Uncertain != test.uncertain {
			t.Fatal("wrong paid request disposition", test, err)
		}
	}
}

func TestMetasoTaskStates(t *testing.T) {
	conn := models.RuntimeConnection{Provider: "metaso", BaseURL: "https://metaso.cn/api/minimax/v2"}
	for _, test := range []struct{ body, status, code string }{
		{`{"task":{"id":"h3","status":"queued"}}`, "processing", ""},
		{`{"task":{"id":"h3","status":"running"}}`, "processing", ""},
		{`{"task":{"id":"h3","status":"failed"}}`, "failed", ""},
		{`{"task":{"id":"h3","status":"cancelled"}}`, "cancelled", ""},
		{`{"task":{"id":"other","status":"running"}}`, "", "upstream_invalid_response"},
		{`{"task":{"id":"h3","status":"unknown"}}`, "", "upstream_invalid_response"},
		{`{"task":{"id":"h3","status":"succeeded"}}`, "", "upstream_invalid_outputs"},
		{`{"task":`, "", "upstream_invalid_response"},
		{`{"task":{"id":"h3","status":"succeeded",` +
			`"content":{"url":"https://127.0.0.1/a"}}}`, "", "upstream_invalid_outputs"},
	} {
		client := &Client{HTTP: &http.Client{Transport: roundTrip(func(*http.Request) (*http.Response, error) {
			return response(200, test.body), nil
		})}}
		task, err := client.PollVideo(context.Background(), conn, "h3")
		if test.code != "" {
			if err == nil || err.Error() != test.code {
				t.Fatal("invalid response accepted", test, err)
			}
		} else if err != nil || task.Status != test.status {
			t.Fatal("wrong task state", test, task, err)
		}
	}
}

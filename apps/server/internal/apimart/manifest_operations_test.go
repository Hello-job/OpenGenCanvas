package apimart

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"opengencanvas.local/server/internal/models"
)

func TestManifestTemplatesAndPollingHints(t *testing.T) {
	ctx := context.Background()
	conn := models.RuntimeConnection{BaseURL: "https://example.test/v1", APIKey: "fixture",
		Headers: map[string]string{"X-Model-Flavor": "connection-override"}}
	m := models.Manifest{Version: 1, SubmitPath: "/{fields.quality}/models/{model}", ModelField: "engine",
		PromptField: "input", ImagesField: "references", ResultPath: "url",
		SubmitQuery:   map[string]string{"mode": "{fields.quality}"},
		SubmitHeaders: map[string]string{"x-model-flavor": "{fields.quality}", "X-Model-Name": "{model}"},
		SubmitBody: map[string]any{"payload": map[string]any{"engine": "{model}", "content": "{prompt}",
			"refs": "{images}", "mode": "{fields.quality}", "options": []any{"{fields.hd}", 10}}},
		Poll: &models.ManifestPoll{Path: "/jobs/{id}", IDPath: "id", StatusPath: "state",
			States:    map[string]string{"waiting": "processing", "done": "completed", "failed": "failed"},
			StagePath: "queue.stage", Stages: map[string]string{"queued": "queued"}, QueueAheadPath: "queue.ahead"}}
	posts := 0
	c := &Client{HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodGet {
			return response(200, `{"state":"waiting","queue":{"stage":"queued","ahead":150}}`), nil
		}
		posts++
		if r.URL.Path != "/v1/quality-high/models/provider-42" || r.URL.Query().Get("mode") != "quality-high" ||
			r.Header.Get("X-Model-Name") != "provider-42" || r.Header.Get("X-Model-Flavor") != "connection-override" ||
			r.Header.Get("Authorization") != "Bearer fixture" {
			t.Fatal("unexpected endpoint or headers", r.URL)
		}
		var actual struct {
			Payload struct {
				Engine, Content, Mode string
				Refs                  []string
				Options               []any
			}
		}
		if err := json.NewDecoder(r.Body).Decode(&actual); err != nil {
			t.Fatal(err)
		}
		p := actual.Payload
		if p.Engine != "provider-42" || p.Content != "paint \"bold\"" || p.Mode != "quality-high" ||
			len(p.Refs) != 1 || len(p.Options) != 2 || p.Options[0] != true || p.Options[1] != float64(10) {
			t.Fatal(actual)
		}
		return response(200, `{"id":"job-1"}`), nil
	})}}
	p := models.MediaProtocol{Manifest: &m, ImageField: "image_urls", MaxImages: 1,
		Parameters: map[string]string{"quality": "quality", "hd": "hd"}}
	params := map[string]any{"quality": "quality-high", "hd": true}
	id, _, err := c.SubmitManifest(ctx, conn, "provider-42", `paint "bold"`, params,
		[]string{"fixture"}, nil, "", p, false)
	if err != nil || id != "job-1" {
		t.Fatal(id, err)
	}
	result, err := c.PollManifest(ctx, conn, m, id, false)
	if err != nil || result.ProviderStage != "queued" || result.QueueAhead != 150 ||
		result.PendingPollDelay(3*time.Second) != time.Minute {
		t.Fatal(result, err)
	}
	params["quality"] = "../unsafe"
	if _, _, err = c.SubmitManifest(ctx, conn, "provider-42", "fixture", params, nil, nil, "", p, false); err == nil {
		t.Fatal("dynamic path escaped its complete segment")
	}
	m.SubmitHeaders["X-Api-Key"] = "fake"
	if m.Valid() || posts != 1 {
		t.Fatal("credential header accepted or invalid submission sent")
	}
}

func TestManifestStreamRejectsPartialAndUnconfirmedAudio(t *testing.T) {
	m := models.Manifest{Version: 1, SubmitPath: "/speech", ModelField: "model", PromptField: "prompt",
		ResponseEncoding: "audio-json-wav", ErrorPath: "code", Errors: map[string]string{"bad": "upstream_failed"},
		StreamAudio: &models.ManifestStream{DataPath: "audio", EndPath: "state", EndValues: []string{"finished"}}}
	for _, tc := range []struct {
		name, framing, contentType, body, code string
	}{
		{"valid-sse", "sse", "text/event-stream", `data: {"audio":"YQ==","state":"finished"}` +
			"\n\ndata: [DONE]\n\n", ""},
		{"missing-terminal", "json", "application/json", `{"audio":"YQ=="}`, "upstream_invalid_response"},
		{"invalid-frame", "json", "application/json", `{"audio":"YQ=="}{`, "upstream_invalid_response"},
		{"invalid-base64", "json", "application/json", `{"audio":"not!","state":"finished"}`,
			"upstream_invalid_response"},
		{"provider-error", "json", "application/json", `{"audio":"YQ=="}{"code":"bad"}`, "upstream_failed"},
		{"sse-done-too-early", "sse", "text/event-stream", `data: {"audio":"YQ=="}` +
			"\n\ndata: [DONE]\n\n", "upstream_invalid_response"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m.StreamAudio.Framing = tc.framing
			c := &Client{HTTP: &http.Client{Transport: roundTrip(func(_ *http.Request) (*http.Response, error) {
				out := response(200, tc.body)
				out.Header.Set("Content-Type", tc.contentType)
				return out, nil
			})}}
			p := models.MediaProtocol{Manifest: &m, AudioMode: "tts"}
			conn := models.RuntimeConnection{BaseURL: "https://example.test"}
			_, result, err := c.SubmitManifest(context.Background(), conn, "fixture", "speech",
				nil, nil, nil, "", p, false)
			if tc.code == "" {
				if err != nil || result == nil || string(result.BinaryAudio) != "a" {
					t.Fatal(result, err)
				}
				return
			}
			var provider *Error
			if result != nil || !errors.As(err, &provider) || provider.Code != tc.code || !provider.Uncertain {
				t.Fatal(result, err)
			}
		})
	}
}

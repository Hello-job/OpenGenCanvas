package httpapitest

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
)

func exerciseStandaloneCreation(t *testing.T, ctx context.Context, service *agent.Service,
	modelID, token, other string,
	call func(string, string, any, string, bool, int) *httptest.ResponseRecorder,
) {
	t.Helper()
	client := service.Client
	defer func() { service.Client = client }()
	for index, name := range []string{
		"", "ogc_read_canvas", "canvas_read_text", "ogc_propose_edits", "ogc_arrange_canvas", "canvas_get_operation",
	} {
		t.Run("standalone "+name, func(t *testing.T) {
			input := agent.Input{RequestID: fmt.Sprintf("a9e00000-0000-4000-8000-%012d", index+1),
				ModelID: modelID, ModelRevision: "chat-v1:1", Text: "写一段夺冠瞬间海报文案"}
			var run agent.Run
			body := call("POST", "/api/v1/agent/runs", input, token, true, 202).Body.Bytes()
			if err := json.Unmarshal(body, &run); err != nil {
				t.Fatal(err)
			}
			posts := 0
			service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
				posts++
				var payload struct {
					Tools []struct {
						Function struct{ Name string } `json:"function"`
					} `json:"tools"`
					Messages []struct {
						Role    string          `json:"role"`
						Content json.RawMessage `json:"content"`
					} `json:"messages"`
				}
				if err := json.NewDecoder(req.Body).Decode(&payload); err != nil {
					return nil, err
				}
				for _, tool := range payload.Tools {
					if strings.HasPrefix(tool.Function.Name, "canvas_") || tool.Function.Name == "ogc_read_canvas" ||
						tool.Function.Name == "ogc_propose_edits" || tool.Function.Name == "ogc_arrange_canvas" {
						t.Error("standalone creation exposed canvas tool", tool.Function.Name)
					}
				}
				if len(payload.Messages) == 0 || payload.Messages[0].Role != "system" ||
					!strings.Contains(string(payload.Messages[0].Content), "Current creation context: standalone.") {
					t.Error("standalone creation context missing")
				}
				delta := map[string]any{"content": "荣耀，在此刻定格。"}
				finish := "stop"
				if name != "" {
					delta = map[string]any{"tool_calls": []any{map[string]any{
						"index": 0, "id": "unexpected_canvas", "type": "function",
						"function": map[string]any{"name": name, "arguments": "{}"},
					}}}
					finish = "tool_calls"
				}
				response := "data: " + mustJSON(map[string]any{"choices": []any{
					map[string]any{"index": 0, "delta": delta, "finish_reason": finish},
				}}) + "\n\ndata: [DONE]\n\n"
				return &http.Response{StatusCode: 200,
					Header: http.Header{"Content-Type": []string{"text/event-stream"}},
					Body:   io.NopCloser(strings.NewReader(response))}, nil
			})}
			if err := service.Execute(ctx, run.ID); err != nil {
				t.Fatal(err)
			}
			var detail agent.Detail
			body = call("GET", "/api/v1/agent/runs/"+run.ID, nil, token, false, 200).Body.Bytes()
			if err := json.Unmarshal(body, &detail); err != nil {
				t.Fatal(err)
			}
			if posts != 1 {
				t.Fatal("unexpected retry", posts)
			}
			if name == "" {
				if detail.Run.Status != "succeeded" {
					t.Fatal("standalone reply failed", detail.Run.ErrorCode)
				}
			} else if detail.Run.Status != "failed" || detail.Run.ErrorCode != "agent_tool_not_allowed" {
				t.Fatal("unexpected canvas call was not rejected", detail.Run.Status, detail.Run.ErrorCode)
			}
			for _, step := range detail.Steps {
				if step.Kind == "tool" {
					t.Fatal("canvas tool executed in standalone creation", step.Name)
				}
			}
			call("GET", "/api/v1/agent/runs/"+run.ID, nil, other, false, 404)
		})
	}
}

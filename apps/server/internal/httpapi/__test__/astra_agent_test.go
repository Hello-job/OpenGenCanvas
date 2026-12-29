package httpapitest

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
)

func testAgentAstra(
	t *testing.T, ctx context.Context, s *agent.Service, request agentRecoveryRequest, token, model string,
) {
	var calls atomic.Int32
	s.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		var body struct {
			Input  []json.RawMessage
			Tools  []map[string]any
			Store  *bool
			Stream bool
		}
		if req.URL.String() != "https://api.openai.com/v1/responses" ||
			json.NewDecoder(req.Body).Decode(&body) != nil ||
			!body.Stream || body.Store == nil || *body.Store ||
			len(body.Tools) == 0 || body.Tools[0]["strict"] != false {
			t.Error("expected a stateless Responses request with tools")
		}
		output := `[{"type":"message","content":[{"type":"output_text","text":"Hello!"}]}]`
		switch calls.Add(1) {
		case 1:
			output = `[{"type":"reasoning","id":"rs_fixture","summary":[],"encrypted_content":"opaque_fixture"},` +
				`{"type":"function_call","name":"list_available_models","call_id":"call_fixture",` +
				`"arguments":"{\"kind\":\"image\"}"}]`
		case 2:
			in, _ := json.Marshal(body.Input)
			for _, value := range []string{"opaque_fixture", "function_call_output", "call_fixture"} {
				if !strings.Contains(string(in), value) {
					t.Error("missing continuation", value)
				}
			}
		default:
			t.Error("unexpected extra dispatch")
		}
		stream := `data: {"type":"response.completed","response":{"output":` + output +
			`,"usage":{"input_tokens":19,"output_tokens":7,"total_tokens":26}}}` + "\n\n"
		return &http.Response{
			StatusCode: 200, Header: http.Header{"Content-Type": {"text/event-stream"}},
			Body: io.NopCloser(strings.NewReader(stream)),
		}, nil
	})}
	if err := s.Queue.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer s.Queue.StopAndCancel(context.Background())
	const path = "/api/v1/agent/runs"
	var accepted agent.Run
	in := agent.Input{
		RequestID: "1714b64a-944f-4c71-b722-7a1635f09188", ModelID: model,
		ModelRevision: "chat-v1:1", Text: "Hello",
	}
	decodeBillingResponse(t, request("POST", path, in, token, true, 202), &accepted)
	for end := time.Now().Add(25 * time.Second); time.Now().Before(end); time.Sleep(80 * time.Millisecond) {
		res := request("GET", path+"/"+accepted.ID, nil, token, false, 200)
		var detail agent.Detail
		decodeBillingResponse(t, res, &detail)
		if detail.Run.Status == "queued" || detail.Run.Status == "running" {
			continue
		}
		if detail.Run.Status != "succeeded" || calls.Load() != 2 ||
			strings.Contains(res.Body.String(), "opaque_fixture") || !strings.Contains(res.Body.String(), "Hello!") {
			t.Fatalf("status=%s error=%s calls=%d", detail.Run.Status, detail.Run.ErrorCode, calls.Load())
		}
		return
	}
	t.Fatal("Astra tool cycle did not finish")
}

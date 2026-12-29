package agent

import (
	"encoding/json"
	"io"
	"strings"
	"testing"
)

func TestAstraToolRequest(t *testing.T) {
	s := snapshot{BaseURL: "https://api.openai.com/v1/", Provider: "openai-compatible", UpstreamModel: "gpt-6.3-astra"}
	s.Config.MaxTokensField = "max_completion_tokens"
	tools, err := encodeExecutionTools(mediaDefinitions())
	if err != nil {
		t.Fatal(err)
	}
	body := map[string]json.RawMessage{
		"messages": json.RawMessage(`[
			{"role":"developer","content":"test"},
			{"role":"user","content":[
				{"type":"text","text":"look"},
				{"type":"image_url","image_url":{"url":"data:image/png;base64,YQ=="}}]},
			{"role":"assistant","content":null,"tool_calls":[
				{"id":"call_1","function":{"name":"ogc_create_media","arguments":"{}"}}]},
			{"role":"tool","tool_call_id":"call_1","content":"ok"}
		]`),
		"max_completion_tokens": raw(256), "tools": tools, "reasoning_effort": raw("high"),
	}
	if !astraTools(s, body) {
		t.Fatal("wrong route")
	}
	s.Astra = &astraContinuation{RunID: "run", ByCall: map[string][]json.RawMessage{
		"call_1": {json.RawMessage(`{"type":"reasoning","encrypted_content":"opaque"}`)},
	}}
	wire, err := astraRequest(s, body, "run")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`"store":false`, `"effort":"high"`, `"max_output_tokens":256`,
		`"input_text"`, `"input_image"`,
		`"type":"function_call_output"`, `"encrypted_content":"opaque"`, `"strict":false`,
	} {
		if !strings.Contains(string(wire), want) {
			t.Errorf("missing %s", want)
		}
	}
	delete(body, "reasoning_effort")
	wire, err = astraRequest(s, body, "other")
	if err != nil || strings.Contains(string(wire), "opaque") || strings.Contains(string(wire), `"effort"`) {
		t.Fatal("unrelated run inherited continuation or effort")
	}
	if astraTools(s, nil) {
		t.Error("unexpected change for tool-free call")
	}
	relay := s
	relay.BaseURL = "https://relay.example/v1"
	if astraTools(relay, body) {
		t.Error("changed third-party route")
	}
	s.UpstreamModel = "another-model"
	if astraTools(s, body) {
		t.Error("changed another model")
	}
}

func TestAstraStream(t *testing.T) {
	const data = `event: response.output_text.delta
data: {"type":"response.output_text.delta","delta":"Hi"}

data: {"type":"response.function_call_arguments.delta","delta":"partial"}
data: {"type":"response.completed","response":{"output":[` +
		`{"type":"message","content":[{"type":"output_text","text":"Hi"}]},` +
		`{"type":"reasoning","encrypted_content":"secret"},` +
		`{"type":"function_call","call_id":"a","name":"one","arguments":"{}"},` +
		`{"type":"function_call","call_id":"b","name":"two","arguments":"{}"}],` +
		`"usage":{"input_tokens":120,"input_tokens_details":{"cached_tokens":20},` +
		`"output_tokens":40,"total_tokens":160}}}
`
	s := newAstraStream(io.NopCloser(strings.NewReader(data)))
	b, err := io.ReadAll(s)
	if err != nil {
		t.Fatal(err)
	}
	usage, err := validateSSE(b)
	if err != nil || string(usage) !=
		`{"cached_tokens":20,"completion_tokens":40,"prompt_tokens":120,"total_tokens":160}` {
		t.Fatal(err, string(usage))
	}
	text := string(b)
	if strings.Count(text, "Hi") != 1 || strings.Contains(text, "partial") || strings.Contains(text, "secret") ||
		strings.Count(text, `"arguments"`) != 2 || !strings.Contains(text, `"finish_reason":"tool_calls"`) ||
		s.firstCall != "a" || len(s.items) != 1 {
		t.Fatal("invalid mapped stream", text)
	}
}

func TestAstraIncomplete(t *testing.T) {
	for _, data := range []string{
		`data: {"type":"response.failed"}`,
		`data: {"type":"response.output_text.delta","delta":"partial"}`,
		`data: {"type":"response.incomplete","response":{"incomplete_details":{"reason":"content_filter"}}}`,
	} {
		if _, err := io.ReadAll(newAstraStream(io.NopCloser(strings.NewReader(data)))); err == nil {
			t.Fatal("accepted interrupted response")
		}
	}
	data := `data: {"type":"response.incomplete","response":{` +
		`"incomplete_details":{"reason":"max_output_tokens"},"output":[` +
		`{"type":"function_call","call_id":"a","name":"one","arguments":"{}"}]}}`
	b, err := io.ReadAll(newAstraStream(io.NopCloser(strings.NewReader(data))))
	if err != nil || strings.Contains(string(b), "tool_calls") {
		t.Fatal("partial tool escaped")
	}
	usage, err := validateSSE(b)
	if err == nil || err.Error() != "agent_output_limit" || len(usage) != 0 {
		t.Fatal("missing counters or truncation not preserved")
	}
}

package agent

import (
	"bytes"
	"strings"
	"testing"
)

func TestNativeResponsePreservesPublicTextAndRealUsage(t *testing.T) {
	response := `{"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"private-reasoning-never-publish","thought":true},{"text":"{\"shots\":[]}"}]}}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":20,"thoughtsTokenCount":5,"totalTokenCount":35,"cachedContentTokenCount":3}}`
	stream, err := nativeResponseSSE(strings.NewReader(response))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(stream, []byte("private-reasoning")) || !bytes.Contains(stream, []byte(`"completion_tokens":25`)) || !bytes.Contains(stream, []byte(`"total_tokens":35`)) {
		t.Fatal("native text/usage adaptation incorrect", string(stream))
	}
	if _, err := validateSSE(stream); err != nil {
		t.Fatal("runtime stream invalid", err)
	}
	stream, err = nativeResponseSSE(strings.NewReader(`{"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"ok"}]}}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(stream, []byte(`"usage"`)) {
		t.Fatal("missing usage was fabricated")
	}
}

func TestNativeResponseRejectsBlockedTruncatedAndUnknownResults(t *testing.T) {
	for _, test := range []struct{ body, code string }{
		{`{"promptFeedback":{"blockReason":"SAFETY"}}`, "agent_upstream_rejected"},
		{`{"candidates":[{"finishReason":"MAX_TOKENS"}]}`, "agent_output_limit"},
		{`{"candidates":[{"finishReason":"SAFETY"}]}`, "agent_upstream_rejected"},
		{`{"candidates":[]}`, "agent_upstream_unknown"},
		{`{"candidates":[{"content":{"parts":[{"text":"incomplete"}]}}]}`, "agent_upstream_unknown"},
		{`{"candidates":`, "agent_upstream_unknown"},
	} {
		if _, err := nativeResponseSSE(strings.NewReader(test.body)); err == nil || err.Error() != test.code {
			t.Fatal(test.code, err)
		}
	}
}

func TestNativeTrialUsesChannelAliasAndCredentials(t *testing.T) {
	s := Service{}
	c := trialChat{Output: 10, Prompt: "test"}
	snap := &c.Snapshot
	snap.Provider = "gemini"
	snap.UpstreamModel = "relay-vision-v2"
	snap.APIKey = "fixture"
	snap.Config.CompatibilityProfile = "gemini-native-v1"
	const base = "https://relay.example/prefix"
	for _, suffix := range []string{"/v1", "/v1beta", "/v1beta/openai"} {
		snap.BaseURL = base + suffix
		r, err := s.trialRequest(t.Context(), c)
		if err != nil || r.URL.String() != base+"/v1beta/models/relay-vision-v2:generateContent" ||
			r.Header.Get("X-Goog-Api-Key") != "fixture" || r.Header.Get("Authorization") != "" {
			t.Fatal("invalid native request", suffix, err)
		}
	}
	snap.Provider = "openai-compatible"
	r, err := s.trialRequest(t.Context(), c)
	if err != nil || r.Header.Get("Authorization") != "Bearer fixture" || r.Header.Get("X-Goog-Api-Key") != "" {
		t.Fatal("relay did not use channel authentication")
	}
	for _, bad := range []string{"", "../alias", "a/b", "secret?x", "a%2fb", "x:y"} {
		snap.UpstreamModel = bad
		if _, err := s.trialRequest(t.Context(), c); err == nil {
			t.Fatal("unsafe alias", bad)
		}
	}
}

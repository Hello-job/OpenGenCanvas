package agent

import (
	"errors"
	"strings"
	"testing"
	"unicode/utf8"

	"opengencanvas.local/server/internal/models"
)

func TestUserReasoningEffort(t *testing.T) {
	for _, tc := range []struct {
		input, expected string
		valid           bool
	}{
		{"", "low", true}, {"high", "high", true}, {"provider-default", "provider-default", true},
		{"max", "", false}, {"HIGH", "", false},
	} {
		t.Run(tc.input, func(t *testing.T) {
			config := models.ChatConfig{AllowedReasoningEfforts: []string{"low", "high"}, ReasoningEffort: "low"}
			options := MediaOptions{ReasoningEffort: tc.input}
			err := applyReasoningEffort(&config, &options)
			if !tc.valid {
				if !errors.Is(err, ErrInvalid) || config.ReasoningEffort != "low" {
					t.Fatal("unsupported level accepted", err)
				}
				return
			}
			if err != nil || config.ReasoningEffort != tc.expected || options.ReasoningEffort != tc.expected {
				t.Fatal(config, options, err)
			}
		})
	}
}

func TestReasoningDeltaByteBoundary(t *testing.T) {
	for _, tc := range []struct {
		input     string
		bytesLeft int
		want      string
	}{
		{"A🌊图", 4, "A"},
		{"A🌊图", 5, "A🌊"},
		{"A🌊图", 8, "A🌊图"},
		{"�好", 3, "�"},
		{"a\xffb", 4, "a"},
		{"末", 0, ""},
	} {
		if got := reasoningDelta(tc.input, 32000-tc.bytesLeft); got != tc.want {
			t.Errorf("delta %q with %d bytes left = %q, want %q", tc.input, tc.bytesLeft, got, tc.want)
		}
	}
}

func TestReasoningPublisherBoundsAndSelectsText(t *testing.T) {
	if got := reasoningDelta("你好", 31996); got != "你" || !utf8.ValidString(got) {
		t.Fatal(got)
	}
	if reasoningDelta("next", 32000) != "" {
		t.Fatal("limit ignored")
	}
	raw := `data: {"choices":[{"index":1,"delta":{"reasoning_content":"other"}},{"index":0,"delta":{"reasoning_content":"visible","reasoning":"duplicate","signature":"opaque"}}]}`
	if got := chunkReasoning([]byte(raw)); got != "visible" {
		t.Fatal(got)
	}
	if chunkReasoning([]byte(`data: {"choices":[{"delta":{"signature":"opaque","content":"answer"}}]}`)) != "" {
		t.Fatal("non-reasoning data exposed")
	}
}

func TestReasoningStreamCommitsAndPropagatesFailure(t *testing.T) {
	input := "data: {\"choices\":[{\"delta\":{\"reasoning\":\"真实思考\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"正文\"}}]}\n\n"
	var reasoning, answer string
	_, err := readExecutionSSE(strings.NewReader(input), func(string) error { return nil }, nil,
		func(s string) error { answer += s; return nil }, func(s string) error { reasoning += s; return nil })
	if err != nil || reasoning != "真实思考" || answer != "正文" {
		t.Fatal(reasoning, answer, err)
	}
	failed := errors.New("commit failed")
	_, err = readExecutionSSE(strings.NewReader(input), func(string) error { return nil }, nil, nil, func(string) error { return failed })
	if !errors.Is(err, failed) {
		t.Fatal("lost persistence error", err)
	}
}

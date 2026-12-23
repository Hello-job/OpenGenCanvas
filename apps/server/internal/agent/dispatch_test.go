package agent

import (
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"
	"time"
)

func TestSSERequiresDefiniteCompletionAndRealUsage(t *testing.T) {
	for _, input := range []string{
		"data: {\"choices\":[{\"finish_reason\":\"stop\"}]}\n\n",
		"data: {\"choices\":[{}]}\n\ndata: [DONE]\n\n",
		"data: {\"error\":{\"message\":\"private\"}}\n\ndata: [DONE]\n\n",
	} {
		if _, e := validateSSE([]byte(input)); e == nil {
			t.Fatal("incomplete response accepted")
		}
	}
	usage, e := validateSSE([]byte("data: {\"choices\":[{\"finish_reason\":\"stop\"}],\"usage\":{\"prompt_tokens\":3,\"private\":\"secret\",\"total_tokens\":5}}\n\ndata: [DONE]\n\n"))
	if e != nil {
		t.Fatal(e)
	}
	var got map[string]int64
	if json.Unmarshal(usage, &got) != nil || len(got) != 2 || got["total_tokens"] != 5 {
		t.Fatal("usage was fabricated or not filtered")
	}
	usage, e = validateSSE([]byte("data: {\"choices\":[{\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"))
	if e != nil || usage != nil {
		t.Fatal("missing usage must remain unknown")
	}
}

func TestSSERejectsTruncatedToolCallsBeforeRuntimeNormalization(t *testing.T) {
	usage, e := validateSSE([]byte("data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"partial\",\"type\":\"function\",\"function\":{\"name\":\"studio_build_scene\",\"arguments\":\"{\\\"source\\\":\\\"const scene=\"}}]}}]}\n\ndata: {\"choices\":[{\"finish_reason\":\"length\"}],\"usage\":{\"prompt_tokens\":3473,\"completion_tokens\":4096,\"total_tokens\":7569}}\n\ndata: [DONE]\n\n"))
	if e == nil || e.Error() != "agent_output_limit" {
		t.Fatal("truncated tools accepted", e)
	}
	var actual map[string]int
	if json.Unmarshal(usage, &actual) != nil || actual["completion_tokens"] != 4096 {
		t.Fatal("real usage lost after truncation")
	}
	if _, e = validateSSE([]byte("data: {\"choices\":[{\"finish_reason\":\"length\"}]}\n\n")); e == nil || e.Error() != "agent_upstream_unknown" {
		t.Fatal("missing completion marker treated as definite truncation")
	}
}

func TestProgressObservedBeforeCompletionAndBounded(t *testing.T) {
	reader, writer := io.Pipe()
	observed := make(chan string, 2)
	finished := make(chan error, 1)
	go func() {
		_, e := readProgressSSE(reader, func(phase string) error { observed <- phase; return nil })
		finished <- e
	}()
	defer reader.Close()
	defer writer.Close()
	for i := 0; i < 3; i++ {
		if _, e := io.WriteString(writer, "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"private\"}}]}\n\n"); e != nil {
			t.Fatal(e)
		}
	}
	select {
	case phase := <-observed:
		if phase != "thinking" {
			t.Fatal(phase)
		}
	case <-time.After(time.Second):
		t.Fatal("phase buffered until response completion")
	}
	if _, e := io.WriteString(writer, "data: {\"choices\":[{\"delta\":{\"content\":\"public\"}}]}\n\n"); e != nil {
		t.Fatal(e)
	}
	select {
	case phase := <-observed:
		if phase != "responding" {
			t.Fatal("duplicate phase", phase)
		}
	case <-time.After(time.Second):
		t.Fatal("missing response phase")
	}
	writer.Close()
	if e := <-finished; e != nil {
		t.Fatal(e)
	}
	select {
	case phase := <-observed:
		t.Fatal("duplicate event", phase)
	default:
	}
}

func TestProgressStopsReadingWhenPersistenceFails(t *testing.T) {
	sentinel := errors.New("database unavailable")
	_, e := readProgressSSE(strings.NewReader("data: {\"choices\":[{\"delta\":{\"content\":\"x\"}}]}\n\n"), func(string) error { return sentinel })
	if !errors.Is(e, sentinel) {
		t.Fatal("failed event persistence ignored")
	}
}

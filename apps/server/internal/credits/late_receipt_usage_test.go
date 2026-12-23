package credits

import (
	"encoding/json"
	"testing"
)

func TestMergeLogUsage(t *testing.T) {
	current := json.RawMessage(`{"prompt_tokens":42,"cached_tokens":0}`)
	receipt := json.RawMessage(`{"input_tokens":42,"output_tokens":8,"providerPayload":"private"}`)
	got, conflict := mergeLogUsage(current, receipt)
	if conflict || string(got) != `{"cached_tokens":0,"completion_tokens":8,"prompt_tokens":42}` {
		t.Fatalf("merged=%s conflict=%t", got, conflict)
	}
	if after, conflict := mergeLogUsage(got, receipt); conflict || after != nil {
		t.Fatalf("duplicate receipt: %s conflict=%t", after, conflict)
	}
	different := json.RawMessage(`{"input_tokens":43,"output_tokens":8}`)
	if after, conflict := mergeLogUsage(got, different); !conflict || after != nil {
		t.Fatalf("conflicting receipt: %s conflict=%t", after, conflict)
	}
}

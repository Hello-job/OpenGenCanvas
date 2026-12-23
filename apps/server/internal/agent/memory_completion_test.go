package agent

import (
	"context"
	"testing"
	"time"
)

func TestExecutionDeadlineAfterCompletedWork(t *testing.T) {
	expired, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancel()
	if code := executionCode(expired, ""); code != "" {
		t.Fatal("auxiliary work deadline changed completed business work", code)
	}
	if code := executionCode(expired, "agent_model_failed"); code != "agent_timeout" {
		t.Fatal("unfinished model work lost its timeout", code)
	}
	if code := executionCode(context.Background(), "agent_output_limit"); code != "agent_output_limit" {
		t.Fatal("business failure changed", code)
	}
}

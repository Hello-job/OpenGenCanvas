package agent

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

func TestStudioOutputBudgetHonorsScopeAndFrozenLimits(t *testing.T) {
	window, limit := 1000000, 131072
	policy := platform.Defaults()
	snap := snapshot{Policy: &policy, Config: models.ChatConfig{ContextWindow: &window, MaxOutputTokens: &limit}}
	if outputLimit(snap) != 4096 {
		t.Fatal("ordinary Agent budget changed")
	}
	snap.Studio = &studioSnapshot{OutputProtocol: studioCodeProtocol}
	if outputLimit(snap) != 32768 {
		t.Fatal("scene code still uses ordinary chat budget")
	}
	policy.Task.StudioOutputTokens = 8192
	if outputLimit(snap) != 8192 {
		t.Fatal("administrator scene cap ignored")
	}
	limit = 1024
	if outputLimit(snap) != 1024 {
		t.Fatal("model output cap ignored")
	}
	limit = 131072
	window = 16000
	if outputLimit(snap) != 4000 {
		t.Fatal("context reservation ignored")
	}
	window = 1000000
	policy.Task.StudioOutputTokens = 0
	if outputLimit(snap) != 4096 {
		t.Fatal("old accepted scene budget changed")
	}
	policy.Task.StudioOutputTokens = 16384
	var restored snapshot
	if json.Unmarshal(raw(snap), &restored) != nil || outputLimit(restored) != 16384 {
		t.Fatal("scene budget not frozen")
	}
	policy.Task.StudioOutputTokens = 32768
	if outputLimit(restored) != 16384 {
		t.Fatal("live policy replaced frozen scene policy")
	}
}

func TestStudioDirectCodeRespectsAdministratorReasoningChoice(t *testing.T) {
	snap := snapshot{Studio: &studioSnapshot{OutputProtocol: studioCodeProtocol}, UpstreamModel: "deepseek-v4.1-flash", Config: models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", ReasoningEffort: "provider-default"}}
	if !studioUsesNonThinking(snap) {
		t.Fatal("new scene code did not use direct output")
	}
	for _, mutate := range []func(*snapshot){
		func(s *snapshot) { s.Config.ReasoningEffort = "high" },
		func(s *snapshot) { s.Config.CompatibilityProfile = "generic-chat-v1" },
		func(s *snapshot) { s.UpstreamModel = "deepseek-reasoner" },
		func(s *snapshot) { s.Studio = &studioSnapshot{} },
		func(s *snapshot) { s.Studio = nil },
	} {
		copy := snap
		mutate(&copy)
		if studioUsesNonThinking(copy) {
			t.Fatal("direct output overridden outside its frozen protocol")
		}
	}
}

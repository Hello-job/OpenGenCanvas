package agent

import (
	"strings"
	"testing"

	"opengencanvas.local/server/internal/canvas"
)

func TestToolNamesFrozenPerRun(t *testing.T) {
	r := Run{AgentID: "main", MediaOptions: MediaOptions{Context: &canvas.AgentContext{CanvasID: id()}}}
	for _, pair := range [][2]string{
		{previousHarness, runtimeRevision},
		{previousImageCrew, imageCrewRuntime},
		{previousImageAcceptance, imageAcceptanceRuntime},
		{previousCodeAcceptance, codeAcceptanceRuntime},
		{legacyMemoryRevision, runtimeRevision},
		{focusedMediaRevision, runtimeRevision},
		{asynchronousMediaRevision, runtimeRevision},
	} {
		for i, revision := range pair {
			t.Run(revision, func(t *testing.T) {
				snap := snapshot{RuntimeRevision: revision, OrchestrationVersion: orchestrationVersion}
				if !supportedRuntime(revision) ||
					settledMediaRuntime(revision) !=
						(revision != asynchronousMediaRevision && revision != focusedMediaRevision) {
					t.Fatal("changed completion policy")
				}
				names := map[string]bool{}
				instructions := executionSystemPrompt(snap, r)
				for _, tool := range executionDefinitions(snap, r) {
					if names[tool.Name] {
						t.Fatalf("duplicate definition %s", tool.Name)
					}
					names[tool.Name] = true
					instructions += "\n" + tool.Description
				}
				for _, entry := range previousToolNames {
					want, unavailable := entry.current, entry.wireName()
					if i == 0 {
						want, unavailable = unavailable, want
					}
					if !names[want] || names[unavailable] || strings.Contains(instructions, unavailable) {
						t.Errorf("expected only %s, found conflicting tool or instruction %s", want, unavailable)
					}
					if currentToolName(want) != entry.current ||
						recoverableTool(want) != recoverableTool(entry.current) {
						t.Errorf("wrong dispatch/recovery for %s", want)
					}
				}
				for _, tool := range executionDefinitions(snap, Run{AgentID: "main"}) {
					switch currentToolName(tool.Name) {
					case readCanvasTool, proposeEditsTool, arrangeCanvasTool:
						t.Errorf("standalone run exposed %s", tool.Name)
					}
				}
			})
		}
	}
	if supportedRuntime("pi-1.4.0:harness-unknown") ||
		currentToolName("custom_"+readCanvasTool) != "custom_"+readCanvasTool {
		t.Fatal("unexpected alias or runtime")
	}
}

func TestPreviousToolScopeIsExact(t *testing.T) {
	unknown := []string{"canvas", "get_state", "canvas_media", "generate_get_state", "generate__media"}
	for _, tool := range previousToolNames {
		unknown = append(unknown, tool.current, "plugin_"+tool.wireName(), tool.wireName()+"_extra")
	}
	for _, name := range unknown {
		if got := currentToolName(name); got != name {
			t.Errorf("unexpected alias %q for %q", got, name)
		}
	}
}

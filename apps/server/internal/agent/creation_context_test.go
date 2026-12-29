package agent

import (
	"strings"
	"testing"

	"opengencanvas.local/server/internal/canvas"
)

func TestCreationContextTools(t *testing.T) {
	for _, test := range []struct {
		name    string
		options MediaOptions
		canvas  bool
	}{
		{name: "standalone"},
		{name: "empty context", options: MediaOptions{Context: &canvas.AgentContext{}}},
		{name: "canvas", options: MediaOptions{Context: &canvas.AgentContext{CanvasID: "attached"}}, canvas: true},
		{name: "legacy canvas", options: MediaOptions{Canvas: &canvas.AgentPlan{CanvasID: "attached"}}, canvas: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			run := Run{MediaOptions: test.options}
			names := map[string]bool{}
			for _, definition := range executionDefinitions(snapshot{}, run) {
				names[definition.Name] = true
			}
			for _, definition := range canvasDefinitions() {
				if names[definition.Name] != test.canvas {
					t.Fatalf("unexpected canvas access: %s", definition.Name)
				}
			}
			for _, name := range []string{
				"save_creative_draft", "ogc_create_media", "ogc_create_media_batch", "get_media_result",
				"request_user_input", "get_todo_list", "feishu_read_document",
			} {
				if !names[name] {
					t.Fatalf("lost creation capability: %s", name)
				}
			}
			mode := "Current creation context: standalone."
			if test.canvas {
				mode = "Current creation context: attached canvas."
			}
			if !strings.HasPrefix(creationContextPrompt(run), mode) {
				t.Fatal("prompt does not match allowed tools")
			}
		})
	}
}

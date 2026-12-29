package agent

import (
	"errors"
	"testing"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/plugins"
)

func TestExecutionToolSchemas(t *testing.T) {
	parent := id()
	main := Run{AgentID: "main", SkillID: "mm-character-identity-asset-studio",
		MediaOptions: MediaOptions{Context: &canvas.AgentContext{CanvasID: id()}}}
	snap := snapshot{OrchestrationVersion: orchestrationVersion, CreativeDelegationVersion: creativeDelegationVersion}
	for name, definitions := range map[string][]toolDefinition{
		"standalone":                  executionDefinitions(snapshot{}, Run{}),
		"canvas skill and delegation": executionDefinitions(snap, main),
		"code":                        executionDefinitions(snap, Run{AgentID: "code", ParentRunID: &parent}),
		"character":                   {creativeDraftDefinition(characterAgent)},
		"storyboard":                  {creativeDraftDefinition(storyboardAgent)},
		"director":                    directorGeometryDefinitions(),
		"studio":                      studioDefinitions(),
	} {
		t.Run(name, func(t *testing.T) {
			if len(definitions) == 0 {
				t.Fatal("missing tool fixtures")
			}
			if _, err := encodeExecutionTools(definitions); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestRejectMalformedToolSchemas(t *testing.T) {
	for name, schema := range map[string]map[string]any{
		"typed nil properties": {"type": "object", "properties": map[string]any(nil)},
		"null required":        {"type": "object", "required": []string(nil)},
		"duplicate required":   {"type": "object", "required": []string{"x", "x"}},
		"invalid nested type": object(map[string]any{
			"list": map[string]any{"type": "array", "items": map[string]any{"type": "unknown"}},
		}),
		"invalid alternative": object(map[string]any{"x": map[string]any{"oneOf": []any{nil}}}),
		"non-object root":     {"type": "string"},
		"not serializable":    {"type": "object", "default": make(chan int)},
	} {
		t.Run(name, func(t *testing.T) {
			wire, err := encodeExecutionTools([]toolDefinition{{Name: "broken", Parameters: schema}})
			if !errors.Is(err, ErrToolSchema) || wire != nil {
				t.Fatalf("wire=%s err=%v", wire, err)
			}
		})
	}
	valid := toolDefinition{Name: "valid", Parameters: object(nil)}
	if _, err := encodeExecutionTools([]toolDefinition{valid, valid}); !errors.Is(err, ErrToolSchema) {
		t.Fatal("accepted duplicate function names")
	}
}

func TestInvalidFrozenToolStopsBeforeModelStep(t *testing.T) {
	f := newOrchestrationFixture(t)
	r := f.root(t, "check frozen tools")
	snap := snapshot{Config: f.config, PluginProtocol: 1, Plugins: []plugins.Binding{{Tools: []plugins.Tool{
		{Name: "broken", Parameters: map[string]any{"type": "object", "properties": nil}},
	}}}}
	_, err := f.s.dispatch(
		f.ctx,
		r.ID,
		snap,
		raw(map[string]any{"messages": []any{map[string]string{"role": "user", "content": "hello"}}}),
	)
	if !errors.Is(err, ErrToolSchema) || safeCode(err) != "agent_tool_schema_invalid" {
		t.Fatalf("dispatch: %v", err)
	}
	var count int64
	requireOrchestration(t, f.s.DB.ORM.Model(&Step{}).Where("run_id = ?", r.ID).Count(&count).Error)
	if count != 0 {
		t.Fatal("invalid schema created a model step")
	}
	requireOrchestration(t, f.s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		return f.s.finishTx(tx, &r, safeCode(err))
	}))
	requireOrchestration(t, f.s.DB.ORM.First(&r, "id = ?", r.ID).Error)
	if r.Status != "failed" || r.ErrorCode != ErrToolSchema.Error() || r.RecoveryAction != "none" {
		t.Fatalf("unexpected recovery: %s %s %s", r.Status, r.ErrorCode, r.RecoveryAction)
	}
}

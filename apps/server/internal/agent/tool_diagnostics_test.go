package agent

import (
	"strings"
	"testing"
)

func TestSchemaToolIssues(t *testing.T) {
	def := todoDefinitions()[1]
	refs := []toolIssueRef{
		{Path: "/changes/0/dependsOn/0", Rule: "minLength"},
		{Path: "/changes/0", Rule: "anyOf"},
		{Path: "", Rule: "additionalProperties"},
		{Path: "/changes/secret-token", Rule: "type"},
		{Path: "/secret-token", Rule: "type"},
		{Path: "/changes/0/title", Rule: "secret-token"},
		{Path: "", Rule: "required", Field: "secret-token"},
		{Path: "", Rule: "required", Field: "reason"},
	}
	issues := schemaToolIssues(def, refs)
	if len(issues) != 4 {
		t.Fatalf("unexpected diagnostics: %+v", issues)
	}
	value := string(raw(toolErrorDetails("invalid_tool_arguments", issues, toolRepairHint(def.Name))))
	if strings.Contains(value, "secret-token") || !strings.Contains(value, "真实 ID") ||
		!strings.Contains(value, "changes") {
		t.Fatal(value)
	}
}

func TestTodoTransitionDiagnostic(t *testing.T) {
	item := Todo{Status: "completed", Summary: "Saved"}
	err := transitionTodo(&item, "pending", Run{})
	if todoCode(err) != "todo_invalid_transition" {
		t.Fatal(err)
	}
	details := string(raw(todoFailureDetails(err, "/changes/1")))
	if !strings.Contains(details, "/changes/1/status") || !strings.Contains(details, "pending") ||
		!strings.Contains(details, "in_progress") {
		t.Fatal(details)
	}
}

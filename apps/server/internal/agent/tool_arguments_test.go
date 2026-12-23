package agent

import (
	"encoding/json"
	"testing"
)

func TestDurableToolArgumentsIgnoreObjectOrder(t *testing.T) {
	for _, test := range []struct {
		left, right string
		equal       bool
	}{
		{`{"title":"雨夜","content":"分镜"}`, `{"content":"分镜","title":"雨夜"}`, true},
		{`{"nested":{"a":1,"b":2}}`, `{"nested":{"b":2,"a":1}}`, true},
		{`{"content":"第一版"}`, `{"content":"第二版"}`, false},
		{`{"n":9007199254740992}`, `{"n":9007199254740993}`, false},
		{`{"a":[1,2]}`, `{"a":[2,1]}`, false},
		{`{}`, `{} {}`, false},
	} {
		if got := sameToolArguments(json.RawMessage(test.left), json.RawMessage(test.right)); got != test.equal {
			t.Errorf("%s vs %s = %v", test.left, test.right, got)
		}
	}
}

func TestSelectedSkillToolParametersOnWire(t *testing.T) {
	data, err := encodeExecutionTools(
		executionDefinitions(snapshot{}, Run{SkillID: "mm-character-identity-asset-studio"}),
	)
	if err != nil {
		t.Fatal(err)
	}
	var wire []struct {
		Function struct {
			Name       string
			Parameters struct {
				Type                 string
				Properties           map[string]any
				Required             []string
				AdditionalProperties *bool
			}
		}
	}
	if err := json.Unmarshal(data, &wire); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, tool := range wire {
		f := tool.Function
		if f.Name != "skill_capabilities" {
			continue
		}
		found = true
		p := f.Parameters
		if p.Type != "object" || p.Properties == nil || len(p.Properties) != 0 || p.Required == nil ||
			len(p.Required) != 0 ||
			p.AdditionalProperties == nil ||
			*p.AdditionalProperties {
			t.Fatalf("invalid no-argument schema for %s: %+v", f.Name, p)
		}
	}
	if !found {
		t.Fatal("selected skill did not advertise skill_capabilities")
	}
}

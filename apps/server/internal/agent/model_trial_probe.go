package agent

import (
	"bytes"
	"encoding/json"
	"strings"
)

const trialProbeName = "validate_trial"

func trialContent(c trialChat) any {
	if c.Image == "" {
		return c.Prompt
	}
	return []any{
		map[string]string{"type": "text", "text": c.Prompt},
		map[string]any{"type": "image_url", "image_url": map[string]string{"url": c.Image, "detail": "auto"}},
	}
}

func configureTrialTool(body map[string]any) {
	body["tools"] = []any{map[string]any{
		"type": "function",
		"function": map[string]any{
			"name": trialProbeName, "description": "No-op trial. Return the literal marker ok.",
			"parameters": map[string]any{"type": "object", "required": []string{"marker"},
				"properties": map[string]any{"marker": map[string]any{"type": "string", "enum": []string{"ok"}}}},
		},
	}}
	body["tool_choice"] = map[string]any{"type": "function", "function": map[string]string{"name": trialProbeName}}
}

func validTrialToolProbe(data []byte) bool {
	var id, name, arguments strings.Builder
	for _, line := range bytes.Split(data, []byte("\n")) {
		value, ok := strings.CutPrefix(strings.TrimSpace(string(line)), "data:")
		value = strings.TrimSpace(value)
		if !ok || value == "[DONE]" {
			continue
		}
		var packet struct {
			Choices []struct {
				Delta struct {
					Calls []struct {
						Index    int
						ID       string
						Function struct {
							Name      string
							Arguments string
						}
					} `json:"tool_calls"`
				}
			}
		}
		if json.Unmarshal([]byte(value), &packet) != nil || len(packet.Choices) > 1 {
			return false
		}
		for _, choice := range packet.Choices {
			for _, call := range choice.Delta.Calls {
				if call.Index != 0 || len(choice.Delta.Calls) != 1 {
					return false
				}
				id.WriteString(call.ID)
				name.WriteString(call.Function.Name)
				arguments.WriteString(call.Function.Arguments)
				if id.Len() > 256 || name.Len() > 64 || arguments.Len() > 2048 {
					return false
				}
			}
		}
	}
	var args map[string]string
	err := json.Unmarshal([]byte(arguments.String()), &args)
	return id.Len() > 0 && name.String() == trialProbeName && err == nil && len(args) == 1 && args["marker"] == "ok"
}

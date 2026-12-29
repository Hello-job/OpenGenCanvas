package agent

import (
	"encoding/json"
	"strings"
)

// Astra rejects function tools with reasoning on Chat Completions. Only
// change the official route, after the final model and allowed tools are known.
func astraTools(s snapshot, body map[string]json.RawMessage) bool {
	return s.Provider == "openai-compatible" && s.UpstreamModel == "gpt-6.3-astra" &&
		strings.TrimRight(s.BaseURL, "/") == "https://api.openai.com/v1" && len(body["tools"]) > 2
}

type responseMessage struct {
	Role       string
	Content    json.RawMessage
	ToolCallID string `json:"tool_call_id"`
	Calls      []struct {
		ID       string
		Function struct{ Name, Arguments string }
	} `json:"tool_calls"`
}

func astraRequest(s snapshot, body map[string]json.RawMessage, runID string) ([]byte, error) {
	var messages []responseMessage
	var tools []struct{ Function map[string]any }
	if json.Unmarshal(body["messages"], &messages) != nil || len(messages) == 0 ||
		json.Unmarshal(body["tools"], &tools) != nil {
		return nil, ErrInvalid
	}
	input, err := astraInput(s.Astra, runID, messages)
	if err != nil {
		return nil, err
	}
	functions := make([]map[string]any, 0, len(tools))
	for _, t := range tools {
		if t.Function == nil {
			return nil, ErrToolSchema
		}
		t.Function["type"] = "function"
		t.Function["strict"] = false
		functions = append(functions, t.Function)
	}
	request := map[string]any{"model": s.UpstreamModel, "input": input, "tools": functions, "stream": true,
		"store": false, "include": []string{"reasoning.encrypted_content"},
		"max_output_tokens": body[s.Config.MaxTokensField],
	}
	if effort := body["reasoning_effort"]; len(effort) > 0 {
		request["reasoning"] = map[string]any{"effort": effort}
	}
	return json.Marshal(request)
}

func astraInput(continuation *astraContinuation, runID string, messages []responseMessage) ([]any, error) {
	input := make([]any, 0, len(messages))
	for _, m := range messages {
		content, err := responseContent(m.Content)
		if err != nil {
			return nil, err
		}
		switch m.Role {
		case "tool":
			if m.ToolCallID == "" {
				return nil, ErrInvalid
			}
			input = append(input, map[string]any{
				"type": "function_call_output", "call_id": m.ToolCallID, "output": content,
			})
		case "user", "developer", "system", "assistant":
			if m.Role == "assistant" && len(m.Calls) > 0 {
				input = continuation.appendReasoning(input, runID, m.Calls[0].ID)
			}
			if content != "" || len(m.Calls) == 0 {
				input = append(input, map[string]any{"role": m.Role, "content": content})
			}
			for _, call := range m.Calls {
				if m.Role != "assistant" || call.ID == "" || call.Function.Name == "" {
					return nil, ErrInvalid
				}
				input = append(input, map[string]string{"type": "function_call", "call_id": call.ID,
					"name": call.Function.Name, "arguments": call.Function.Arguments})
			}
		default:
			return nil, ErrInvalid
		}
	}
	return input, nil
}

func (c *astraContinuation) appendReasoning(input []any, runID, callID string) []any {
	if c != nil && c.RunID == runID {
		for _, item := range c.ByCall[callID] {
			input = append(input, item)
		}
	}
	return input
}

// Vision references have already been authorized and resolved by resolveVision.
func responseContent(data json.RawMessage) (any, error) {
	var text string
	if len(data) == 0 || json.Unmarshal(data, &text) == nil {
		return text, nil
	}
	var parts []struct {
		Type, Text string
		Image      struct{ URL, Detail string } `json:"image_url"`
	}
	if json.Unmarshal(data, &parts) != nil {
		return nil, ErrInvalid
	}
	out := make([]map[string]string, 0, len(parts))
	for _, p := range parts {
		switch p.Type {
		case "text":
			out = append(out, map[string]string{"type": "input_text", "text": p.Text})
		case "image_url":
			image := map[string]string{"type": "input_image", "image_url": p.Image.URL}
			if p.Image.Detail != "" {
				image["detail"] = p.Image.Detail
			}
			out = append(out, image)
		default:
			return nil, ErrInvalid
		}
	}
	return out, nil
}

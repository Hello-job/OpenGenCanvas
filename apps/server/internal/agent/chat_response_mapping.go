package agent

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"strings"

	"opengencanvas.local/server/internal/models"
)

const mappedChatSize = 8 * 1024 * 1024

var errChatMapping = errors.New("agent_upstream_unknown")

type mappedChatStream struct {
	input   *io.LimitedReader
	scanner *bufio.Scanner
	out     []byte
	fields  models.ChatResponseMapping
}

func mappedChatResponse(reader io.Reader, m *models.ChatResponseMapping) io.Reader {
	if m == nil {
		return reader
	}
	input := &io.LimitedReader{R: reader, N: mappedChatSize + 1}
	scanner := bufio.NewScanner(input)
	scanner.Buffer(make([]byte, 4096), mappedChatSize)
	return &mappedChatStream{input: input, scanner: scanner, fields: *m}
}

func (s *mappedChatStream) Read(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	if len(s.out) == 0 {
		if !s.scanner.Scan() {
			if s.input.N == 0 || s.scanner.Err() != nil {
				return 0, errChatMapping
			}
			return 0, io.EOF
		}
		line, err := remapChatLine(s.scanner.Bytes(), s.fields)
		if err != nil {
			return 0, err
		}
		s.out = append(line, '\n')
	}
	n := copy(p, s.out)
	s.out = s.out[n:]
	return n, nil
}

func remapChatLine(line []byte, fields models.ChatResponseMapping) ([]byte, error) {
	value, ok := bytes.CutPrefix(bytes.TrimSpace(line), []byte("data:"))
	if !ok || bytes.Equal(bytes.TrimSpace(value), []byte("[DONE]")) {
		return bytes.Clone(line), nil
	}
	var chunk struct {
		ID      string                       `json:"id,omitempty"`
		Model   string                       `json:"model,omitempty"`
		Choices []map[string]json.RawMessage `json:"choices"`
		Usage   json.RawMessage              `json:"usage,omitempty"`
		Error   json.RawMessage              `json:"error,omitempty"`
	}
	if err := json.Unmarshal(value, &chunk); err != nil || len(chunk.Choices) > 32 || len(chunk.Error) != 0 {
		return nil, errChatMapping
	}
	for _, choice := range chunk.Choices {
		if raw := choice["delta"]; len(raw) > 0 && !bytes.Equal(raw, []byte("null")) {
			delta, err := remapChatDelta(raw, fields)
			if err != nil {
				return nil, err
			}
			choice["delta"] = delta
		}
	}
	encoded, err := json.Marshal(chunk)
	if err != nil {
		return nil, errChatMapping
	}
	return append([]byte("data: "), encoded...), nil
}

func remapChatDelta(raw json.RawMessage, fields models.ChatResponseMapping) (json.RawMessage, error) {
	var data map[string]any
	if json.Unmarshal(raw, &data) != nil {
		return nil, errChatMapping
	}
	delta := map[string]any{}
	for _, key := range []string{"role", "content", "reasoning", "reasoning_content", "tool_calls"} {
		if v, ok := data[key]; ok {
			delta[key] = v
		}
	}
	for out, path := range map[string]string{"content": fields.TextPath, "reasoning_content": fields.ReasoningPath} {
		if delta[out] == nil {
			if value, ok := chatMappedValue(data, path).(string); ok {
				delta[out] = value
			}
		}
	}
	if delta["tool_calls"] == nil {
		if rawTools := chatMappedValue(data, fields.ToolCallsPath); rawTools != nil {
			calls, err := remapChatTools(rawTools, fields)
			if err != nil {
				return nil, err
			}
			delta["tool_calls"] = calls
		}
	}
	return json.Marshal(delta)
}

func remapChatTools(value any, m models.ChatResponseMapping) ([]map[string]any, error) {
	list, ok := value.([]any)
	if !ok || len(list) > 128 {
		return nil, errChatMapping
	}
	out := make([]map[string]any, 0, len(list))
	for _, item := range list {
		index, ok := chatMappedValue(item, m.ToolIndexPath).(float64)
		if !ok || index < 0 || index >= 128 || float64(int(index)) != index {
			return nil, errChatMapping
		}
		fn := map[string]any{}
		call := map[string]any{"index": int(index), "type": "function", "function": fn}
		if id, ok := chatMappedValue(item, m.ToolIDPath).(string); ok {
			call["id"] = id
		}
		if name, ok := chatMappedValue(item, m.ToolNamePath).(string); ok {
			fn["name"] = name
		}
		switch v := chatMappedValue(item, m.ToolArgsPath).(type) {
		case string:
			fn["arguments"] = v
		case map[string]any:
			raw, err := json.Marshal(v)
			if err != nil {
				return nil, errChatMapping
			}
			fn["arguments"] = string(raw)
		case nil:
		default:
			return nil, errChatMapping
		}
		out = append(out, call)
	}
	return out, nil
}

func chatMappedValue(value any, path string) any {
	if path == "" {
		return nil
	}
	for _, key := range strings.Split(path, ".") {
		switch node := value.(type) {
		case map[string]any:
			value = node[key]
		case []any:
			i, err := strconv.Atoi(key)
			if err != nil || i < 0 || i >= len(node) {
				return nil
			}
			value = node[i]
		default:
			return nil
		}
	}
	return value
}

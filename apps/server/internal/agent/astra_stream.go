package agent

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
)

// Keep provider-encrypted items in the run's sealed snapshot only. The UI,
// Node runtime and wallet receive the ordinary text, calls and counters.
type astraContinuation struct {
	RunID  string
	ByCall map[string][]json.RawMessage
}

type astraStream struct {
	io.ReadCloser
	input           *io.LimitedReader
	scan            *bufio.Scanner
	out             bytes.Buffer
	done, wroteText bool
	firstCall       string
	items           []json.RawMessage
}

func newAstraStream(body io.ReadCloser) *astraStream {
	input := &io.LimitedReader{R: body, N: mappedChatSize + 1}
	scan := bufio.NewScanner(input)
	scan.Buffer(make([]byte, 4096), mappedChatSize)
	return &astraStream{ReadCloser: body, input: input, scan: scan}
}

func (s *astraStream) Read(p []byte) (int, error) {
	for s.out.Len() == 0 {
		if s.done {
			return 0, io.EOF
		}
		if !s.scan.Scan() || s.input.N == 0 {
			return 0, errChatMapping
		}
		line, ok := bytes.CutPrefix(bytes.TrimSpace(s.scan.Bytes()), []byte("data:"))
		if !ok {
			continue
		}
		if err := s.event(line); err != nil {
			return 0, err
		}
	}
	return s.out.Read(p)
}

func (s *astraStream) chunk(delta map[string]any, finish string, usage map[string]json.RawMessage) {
	choice := map[string]any{"index": 0, "delta": delta}
	if finish != "" {
		choice["finish_reason"] = finish
	}
	chunk := map[string]any{"choices": []any{choice}}
	if usage != nil {
		chunk["usage"] = usage
	}
	s.out.WriteString("data: ")
	s.out.Write(raw(chunk))
	s.out.WriteString("\n\n")
}

type astraResult struct {
	Output     []json.RawMessage
	Usage      map[string]json.RawMessage
	Incomplete struct{ Reason string } `json:"incomplete_details"`
}

func (s *astraStream) event(line []byte) error {
	var event struct {
		Type     string
		Delta    json.RawMessage
		Response *astraResult
	}
	if json.Unmarshal(line, &event) != nil {
		return errChatMapping
	}
	switch event.Type {
	case "response.output_text.delta", "response.refusal.delta":
		var text string
		if json.Unmarshal(event.Delta, &text) != nil {
			return errChatMapping
		}
		if text != "" {
			s.chunk(map[string]any{"content": text}, "", nil)
			s.wroteText = true
		}
	case "error", "response.failed":
		return errChatMapping
	case "response.completed", "response.incomplete":
		if event.Response == nil {
			return errChatMapping
		}
		return s.finish(event.Response, event.Type == "response.incomplete")
	}
	return nil
}

func (s *astraStream) writeFinalText(content []struct{ Text, Refusal string }) {
	if s.wroteText {
		return
	}
	for _, part := range content {
		if text := part.Text + part.Refusal; text != "" {
			s.chunk(map[string]any{"content": text}, "", nil)
		}
	}
}

// Use the authoritative terminal output once, never execute argument fragments.
func (s *astraStream) finish(result *astraResult, incomplete bool) error {
	finish := "stop"
	if incomplete {
		if result.Incomplete.Reason != "max_output_tokens" {
			return errChatMapping
		}
		finish = "length"
	}
	index := 0
	for _, data := range result.Output {
		var item struct {
			Type, Name, Arguments string
			CallID                string `json:"call_id"`
			Encrypted             string `json:"encrypted_content"`
			Content               []struct{ Text, Refusal string }
		}
		if json.Unmarshal(data, &item) != nil {
			return errChatMapping
		}
		switch item.Type {
		case "reasoning":
			if item.Encrypted != "" {
				s.items = append(s.items, data)
			}
		case "message":
			s.writeFinalText(item.Content)
		case "function_call":
			if incomplete {
				continue
			}
			if item.CallID == "" || item.Name == "" {
				return errChatMapping
			}
			if index == 0 {
				s.firstCall = item.CallID
			}
			call := map[string]any{"index": index, "id": item.CallID, "type": "function",
				"function": map[string]string{"name": item.Name, "arguments": item.Arguments}}
			s.chunk(map[string]any{"tool_calls": []any{call}}, "", nil)
			index++
			finish = "tool_calls"
		}
	}
	usage := map[string]json.RawMessage{}
	for from, to := range map[string]string{
		"input_tokens":          "prompt_tokens",
		"output_tokens":         "completion_tokens",
		"total_tokens":          "total_tokens",
		"input_tokens_details":  "prompt_tokens_details",
		"output_tokens_details": "completion_tokens_details",
	} {
		if v := result.Usage[from]; v != nil {
			usage[to] = v
		}
	}
	s.chunk(map[string]any{}, finish, usage)
	s.out.WriteString("data: [DONE]\n\n")
	s.done = true
	return nil
}

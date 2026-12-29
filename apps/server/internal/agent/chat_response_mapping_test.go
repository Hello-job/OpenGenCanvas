package agent

import (
	"io"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestMappedChatResponse(t *testing.T) {
	m := &models.ChatResponseMapping{TextPath: "answer.0", ReasoningPath: "reflection",
		ToolCallsPath: "calls", ToolIndexPath: "i", ToolIDPath: "key", ToolNamePath: "fn.name", ToolArgsPath: "fn.args"}
	input := "data: " +
		`{"choices":[{"index":0,"delta":{"answer":["part"],"reflection":"think","calls":[` +
		`{"i":0,"key":"tool-1","fn":{"name":"lookup","args":{"id":3}}}]}}]}` +
		"\n\ndata: " + `{"choices":[{"index":0,"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":3}}` +
		"\n\ndata: [DONE]\n\n"
	data, err := io.ReadAll(mappedChatResponse(strings.NewReader(input), m))
	if err != nil {
		t.Fatal(err)
	}
	usage, err := validateSSE(data)
	if err != nil || string(usage) != `{"prompt_tokens":3}` {
		t.Fatalf("%s %v", usage, err)
	}
	line := strings.Split(string(data), "\n")[0]
	if chunkText([]byte(line)) != "part" || chunkReasoning([]byte(line)) != "think" ||
		!strings.Contains(line, `"function":{"arguments":"{\"id\":3}","name":"lookup"}`) ||
		!strings.Contains(line, `"id":"tool-1"`) {
		t.Fatal(line)
	}
	malformed := strings.Replace(input, `"i":0`, `"i":999`, 1)
	if _, err = io.ReadAll(mappedChatResponse(strings.NewReader(malformed), m)); err == nil {
		t.Fatal("malformed index accepted")
	}
}

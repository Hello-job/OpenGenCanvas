package models

// ChatResponseMapping adapts fields inside Chat Completions SSE deltas.
// The request format, error envelope, usage and stream terminal remain standard.
type ChatResponseMapping struct {
	TextPath      string `json:"textPath,omitempty"`
	ReasoningPath string `json:"reasoningPath,omitempty"`
	ToolCallsPath string `json:"toolCallsPath,omitempty"`
	ToolIndexPath string `json:"toolIndexPath,omitempty"`
	ToolIDPath    string `json:"toolIdPath,omitempty"`
	ToolNamePath  string `json:"toolNamePath,omitempty"`
	ToolArgsPath  string `json:"toolArgsPath,omitempty"`
}

func (m ChatResponseMapping) valid() bool {
	if m.TextPath == "" && m.ReasoningPath == "" && m.ToolCallsPath == "" {
		return false
	}
	for _, p := range []string{m.TextPath, m.ReasoningPath} {
		if p != "" && !selector.MatchString(p) {
			return false
		}
	}
	for _, p := range []string{m.ToolCallsPath, m.ToolIndexPath, m.ToolIDPath, m.ToolNamePath, m.ToolArgsPath} {
		if m.ToolCallsPath == "" && p != "" || m.ToolCallsPath != "" && !selector.MatchString(p) {
			return false
		}
	}
	return true
}

package agent

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"opengencanvas.local/server/internal/canvas"
)

var mediaReferenceMarker = regexp.MustCompile(
	`(?i)\[(image|video)\s+(\d+)\]|\b(image|video)\s+(\d+)\b|(?:参考图|图片|图)\s*(\d+)`,
)

// Only actual ordered inputs become mentions. Unbound numbers remain literal text.
func boundMediaPrompt(prompt string, references []canvas.Node) (string, []canvas.PromptPart) {
	prompt = strings.TrimSpace(prompt)
	if len(references) == 0 {
		return prompt, nil
	}
	byLabel, labels := map[string]string{}, map[string]string{}
	assets := map[string]map[string]int{"image": {}, "video": {}}
	ordered := []string{}
	for _, node := range references {
		indices := assets[node.Type]
		if indices == nil || node.Data.AssetID == "" {
			continue
		}
		index, ok := indices[node.Data.AssetID]
		if ok {
			continue
		}
		index = len(indices) + 1
		indices[node.Data.AssetID] = index
		label := fmt.Sprintf("[%s %d]", node.Type, index)
		byLabel[label], labels[node.ID] = node.ID, label
		ordered = append(ordered, node.ID)
	}
	parts, used, offset := []canvas.PromptPart{}, map[string]bool{}, 0
	for _, match := range mediaReferenceMarker.FindAllStringSubmatchIndex(prompt, -1) {
		label := mediaMarkerLabel(prompt, match)
		nodeID := byLabel[label]
		if nodeID == "" {
			continue
		}
		if match[0] > offset {
			parts = append(parts, canvas.PromptPart{Type: "text", Text: prompt[offset:match[0]]})
		}
		parts = append(parts, canvas.PromptPart{Type: "reference", NodeID: nodeID})
		used[nodeID], offset = true, match[1]
	}
	if offset < len(prompt) {
		parts = append(parts, canvas.PromptPart{Type: "text", Text: prompt[offset:]})
	}
	prefix := []canvas.PromptPart{}
	for _, nodeID := range ordered {
		if used[nodeID] {
			continue
		}
		if len(prefix) > 0 {
			prefix = append(prefix, canvas.PromptPart{Type: "text", Text: " "})
		}
		prefix = append(prefix, canvas.PromptPart{Type: "reference", NodeID: nodeID})
	}
	if len(prefix) > 0 && len(parts) > 0 {
		prefix = append(prefix, canvas.PromptPart{Type: "text", Text: " "})
	}
	parts = append(prefix, parts...)
	var rendered strings.Builder
	for _, part := range parts {
		if part.Type == "reference" {
			rendered.WriteString(labels[part.NodeID])
		} else {
			rendered.WriteString(part.Text)
		}
	}
	return rendered.String(), parts
}

func mediaMarkerLabel(prompt string, match []int) string {
	kind, number := "image", ""
	for _, group := range []int{1, 3} {
		if match[group*2] >= 0 {
			kind = strings.ToLower(prompt[match[group*2]:match[group*2+1]])
			number = prompt[match[(group+1)*2]:match[(group+1)*2+1]]
			break
		}
	}
	if number == "" {
		number = prompt[match[10]:match[11]]
	}
	index, _ := strconv.Atoi(number)
	return fmt.Sprintf("[%s %d]", kind, index)
}

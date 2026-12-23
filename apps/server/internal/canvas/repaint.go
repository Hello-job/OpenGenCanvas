package canvas

import "strings"

// The saved repaint reference is immutable input, independent of later source-node edits.
// Provenance edges remain visual; only the composed reference is sent to the image adapter.
func repaintExecution(node Node, result ExecutionInput) (ExecutionInput, error) {
	prompt := strings.TrimSpace(node.Data.Prompt)
	result.RepaintUserPrompt = prompt
	if prompt == "" && result.ImageRecipe == nil {
		return result, ErrInvalid
	}
	result.Prompt = "Naturally redraw only the transparent-channel area in the image. The last image is the main image with transparency to redraw; keep its original content outside the edited area. Redraw prompt: " + prompt
	if ratio, ok := result.Parameters["ratio"].(string); ok && ratio != "" {
		result.Prompt += " Requested output aspect ratio: " + ratio + "."
	}
	if result.ImageRecipe != nil {
		result.Prompt = result.ImageRecipe.Mark(prompt)
	}
	result.InputAssetIDs = []string{node.Data.Repaint.InputAssetID}
	value := *node.Data.Repaint
	result.Repaint = &value
	return result, nil
}

package agent

import (
	"fmt"
	"testing"
)

func TestPromptImageOrder(t *testing.T) {
	a, b := "aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002"
	parts := []PromptPart{{Type: "text", Text: "Use "}, {Type: "image", AssetID: a}, {Type: "text", Text: " then "}, {Type: "image", AssetID: b}, {Type: "image", AssetID: a}}
	text, images, _, err := serializePrompt(parts, []string{b, a})
	if err != nil || text != "Use [image 2] then [image 1][image 2]" || images[0].AssetID != b || images[1].AssetID != a {
		t.Fatal(text, images, err)
	}
	text, _, _, err = serializePrompt(parts, nil)
	if err != nil || text != "Use [image 1] then [image 2][image 1]" {
		t.Fatal("legacy ordering changed", text, err)
	}
	for _, order := range [][]string{{}, {a}, {a, a}, {a, b, a}, {a, "aaaaaaaa-0000-4000-8000-000000000003"}} {
		if _, _, _, err = serializePrompt(parts, order); err == nil {
			t.Fatal("invalid order accepted", order)
		}
	}
}

func TestPromptPlatformImageBound(t *testing.T) {
	parts := []PromptPart{}
	for i := 1; i <= 32; i++ {
		parts = append(parts, PromptPart{Type: "image", AssetID: fmt.Sprintf("aaaaaaaa-0000-4000-8000-%012d", i)})
	}
	if _, _, _, err := serializePrompt(parts, nil); err != nil {
		t.Fatal(err)
	}
	parts = append(parts, PromptPart{Type: "image", AssetID: "aaaaaaaa-0000-4000-8000-000000000033"})
	if _, _, _, err := serializePrompt(parts, nil); err == nil {
		t.Fatal("platform bound bypassed")
	}
}

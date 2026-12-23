package canvas

import (
	"regexp"
	"strings"
)

// TextBlock is the supported subset of the Tiptap document schema.
type TextBlock struct {
	Type    string          `json:"type"`
	Content []TextBlock     `json:"content,omitempty"`
	Text    string          `json:"text,omitempty"`
	Marks   []TextMark      `json:"marks,omitempty"`
	Attrs   *TextAttributes `json:"attrs,omitempty"`
}

type TextMark struct {
	Type string `json:"type"`
}

type TextAttributes struct {
	Level int    `json:"level,omitempty"`
	Start *int32 `json:"start,omitempty"`
	Type  string `json:"type,omitempty"`
}

var textColorPattern = regexp.MustCompile(`^#[0-9a-f]{6}$`)

func (d *Data) setPlainText(text string) {
	if d.Text != text {
		d.Text = text
		d.RichText = nil
	}
}

func textDataOK(node Node) bool {
	doc, color := node.Data.RichText, node.Data.TextColor
	if doc == nil && color == "" {
		return true
	}
	if node.Type != "text" || (color != "" && !textColorPattern.MatchString(color)) {
		return false
	}
	if doc == nil {
		return true
	}
	var lines []string
	return doc.Type == "doc" && textBlockOK(*doc, 0, &lines) &&
		strings.Join(lines, "\n") == node.Data.Text
}

func textBlockOK(node TextBlock, depth int, lines *[]string) bool {
	if depth > 32 || node.Text != "" || len(node.Marks) > 0 || !textAttributesOK(node) {
		return false
	}
	switch node.Type {
	case "paragraph", "heading":
		var line strings.Builder
		for _, child := range node.Content {
			if !textInlineOK(child, &line) {
				return false
			}
		}
		*lines = append(*lines, line.String())
		return true
	case "horizontalRule":
		*lines = append(*lines, "")
		return len(node.Content) == 0
	case "doc", "listItem", "bulletList", "orderedList":
		if len(node.Content) == 0 || (node.Type == "listItem" && node.Content[0].Type != "paragraph") {
			return false
		}
		inList := node.Type == "bulletList" || node.Type == "orderedList"
		for _, child := range node.Content {
			if child.Type == "doc" || (child.Type == "listItem") != inList || !textBlockOK(child, depth+1, lines) {
				return false
			}
		}
		return true
	default:
		return false
	}
}

func textAttributesOK(node TextBlock) bool {
	a := node.Attrs
	switch node.Type {
	case "heading":
		return a != nil && a.Level >= 1 && a.Level <= 3 && a.Start == nil && a.Type == ""
	case "orderedList":
		if a == nil {
			return true
		}
		switch a.Type {
		case "", "1", "a", "A", "i", "I":
			return a.Level == 0
		}
		return false
	default:
		return a == nil
	}
}

func textInlineOK(node TextBlock, line *strings.Builder) bool {
	if node.Attrs != nil || len(node.Content) > 0 {
		return false
	}
	var bold, italic bool
	for _, mark := range node.Marks {
		switch {
		case mark.Type == "bold" && !bold:
			bold = true
		case mark.Type == "italic" && !italic:
			italic = true
		default:
			return false
		}
	}
	switch {
	case node.Type == "text" && node.Text != "" && !strings.ContainsRune(node.Text, 0):
		line.WriteString(node.Text)
	case node.Type == "hardBreak" && node.Text == "":
		line.WriteByte('\n')
	default:
		return false
	}
	return true
}

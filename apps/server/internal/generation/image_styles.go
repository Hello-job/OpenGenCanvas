package generation

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"

	"opengencanvas.local/server/internal/legacy"
)

//go:embed image_styles.json
var imageStyleData []byte

var (
	ErrStyleInvalid = errors.New("invalid_image_style")
	ErrStyleChanged = errors.New("image_style_changed")
	imageStyles     = loadImageStyles()
)

type ImageStyleSelection struct {
	ID       string `json:"id"`
	Revision string `json:"revision"`
}

// ImageStyle is frozen on acceptance; preview images are never upstream references.
type ImageStyle struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Category       string `json:"category"`
	Revision       string `json:"revision"`
	PromptTemplate string `json:"promptTemplate,omitempty"`
	PromptOverhead int    `json:"promptOverhead,omitempty"`
	PreviewURL     string `json:"previewUrl"`
	SourceName     string `json:"sourceName"`
	SourceURL      string `json:"sourceUrl,omitempty"`
	OriginalName   string `json:"originalName,omitempty"`
	License        string `json:"license"`
}

func loadImageStyles() []ImageStyle {
	var styles []ImageStyle
	if err := json.Unmarshal(imageStyleData, &styles); err != nil {
		panic("invalid embedded image styles")
	}
	seen := map[string]bool{}
	categories := map[string]bool{
		"photography": true, "illustration": true, "painting": true, "3d": true, "design": true,
	}
	for i := range styles {
		style := &styles[i]
		if style.ID == "" || seen[style.ID] || !categories[style.Category] || style.Name == "" ||
			strings.Count(style.PromptTemplate, "{prompt}") != 1 || style.SourceName == "" || style.License == "" {
			panic("invalid embedded image style")
		}
		seen[style.ID] = true
		// Covers can be recompressed without invalidating an accepted recipe.
		recipe := *style
		recipe.PreviewURL = ""
		// Revisions include the original source label. Preserve saved selections
		// while storing and displaying the current product name on new tasks.
		if recipe.SourceName == "OpenGenCanvas" {
			recipe.SourceName = legacy.ProductName
		}
		raw, _ := json.Marshal(recipe)
		sum := sha256.Sum256(raw)
		style.Revision = hex.EncodeToString(sum[:])
	}
	return styles
}

func publicStyle(s ImageStyle) ImageStyle {
	if s.SourceName == legacy.ProductName {
		s.SourceName = "OpenGenCanvas"
	}
	s.PromptOverhead = len([]rune(strings.Replace(s.PromptTemplate, "{prompt}", "", 1)))
	s.PromptTemplate = ""
	return s
}
func ImageStyles() []ImageStyle {
	rows := make([]ImageStyle, len(imageStyles))
	for i, s := range imageStyles {
		rows[i] = publicStyle(s)
	}
	return rows
}

func toolStyleInput(input ImageToolInput, prefix string) (Input, error) {
	prompt := strings.TrimSpace(prefix + "\n" + input.Prompt)
	in := Input{toolImage: true, ScopeID: input.ScopeID, ModelID: input.ModelID,
		TemplateRevision: input.TemplateRevision, Prompt: strings.TrimSpace(prompt),
		Parameters: input.Parameters, InputAssetIDs: input.InputAssetIDs}
	if prefix != "" {
		in.toolUserPrompt = strings.TrimSpace(input.Prompt)
	}
	if input.Style == nil {
		return in, nil
	}
	if in.Prompt == "" {
		return Input{}, ErrInvalid
	}
	for _, style := range imageStyles {
		if style.ID != input.Style.ID {
			continue
		}
		if style.Revision != input.Style.Revision {
			return Input{}, ErrStyleChanged
		}
		raw, err := json.Marshal(style)
		if err != nil {
			return Input{}, err
		}
		in.toolUserPrompt, in.toolStyleJSON = strings.TrimSpace(input.Prompt), string(raw)
		in.Prompt = strings.Replace(style.PromptTemplate, "{prompt}", in.Prompt, 1)
		return in, nil
	}
	return Input{}, ErrStyleInvalid
}

func freezeToolStyle(task *Task, in Input) {
	if in.toolTemplateJSON != "" {
		task.ImageTemplateJSON = in.toolTemplateJSON
	}
	if in.toolUserPrompt != "" {
		task.UserPrompt = in.toolUserPrompt
	}
	if in.toolProductJSON != "" {
		task.UserPrompt, task.ProductSetJSON = in.toolUserPrompt, in.toolProductJSON
	}
	if in.toolStyleJSON != "" {
		task.UserPrompt, task.ImageStyleJSON = in.toolUserPrompt, in.toolStyleJSON
	}
}

func readTaskImageSnapshots(task *Task) error {
	if task.ImageTemplateJSON != "" && json.Unmarshal([]byte(task.ImageTemplateJSON), &task.ImageTemplate) != nil {
		return errors.New("invalid_stored_task")
	}
	if task.ProductSetJSON != "" && json.Unmarshal([]byte(task.ProductSetJSON), &task.ProductSet) != nil {
		return errors.New("invalid_stored_task")
	}
	if task.ImageOperationJSON != "" && json.Unmarshal([]byte(task.ImageOperationJSON), &task.ImageOperation) != nil {
		return errors.New("invalid_stored_task")
	}
	if task.ImageStyleJSON != "" && json.Unmarshal([]byte(task.ImageStyleJSON), &task.Style) != nil {
		return errors.New("invalid_stored_task")
	}
	if task.Style != nil {
		s := publicStyle(*task.Style)
		task.Style = &s
		task.Prompt = task.UserPrompt
	}
	return nil
}

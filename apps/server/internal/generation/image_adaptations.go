package generation

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"maps"
	"regexp"
	"slices"
	"strings"

	xdraw "golang.org/x/image/draw"
	"opengencanvas.local/server/internal/storage"
)

// Each output has one target. Its position is stable across retries and version history.
type ImageAdaptationTarget struct {
	Language string `json:"language,omitempty"`
	Ratio    string `json:"ratio,omitempty"`
	Size     string `json:"size,omitempty"`
	Width    int    `json:"width,omitempty"`
	Height   int    `json:"height,omitempty"`
}

var modelPixelSize = regexp.MustCompile(`^[1-9][0-9]{0,3}x[1-9][0-9]{0,3}$`)

var translationLanguages = strings.Fields("中文 英文 日语 韩语 西班牙语（墨西哥） 德语 法语 葡萄牙语（巴西） 泰语 " +
	"印尼语 越南语 马来语 阿拉伯语 西班牙语（西班牙） 葡萄牙语（葡萄牙）")

var dedicatedImageTemplates = []ImageTemplate{
	imageRemakeTemplate,
	{ID: "image-makeover", Name: "妆造焕新", Revision: "image-makeover-v1", Category: "photography",
		Prompt:       "第一张图只提供妆容、发型、配饰与服饰参考。为后续人物图中的人物应用该妆造，保留人物身份、五官、姿态和环境。",
		PreviewURL:   "/skill-covers/mm-fashion-scene-video-planner.webp",
		DefaultCount: 1, MinReferences: 2, MaxReferences: 4},
	{ID: "image-translate", Name: "图片翻译", Revision: "image-translate-v1", Category: "design",
		Prompt:       "翻译原图中可见的文字，保留意思、数字、品牌、图片与排版，仅作译文所需的字体和布局调整。",
		PreviewURL:   "/skill-covers/mm-poster-motion-generator.webp",
		DefaultCount: 1, MinReferences: 1, MaxReferences: 1},
	{ID: "image-resize", Name: "图片多尺寸", Revision: "image-resize-v1", Category: "design",
		Prompt:       "根据目标画幅重新排布原图，保持主体完整、文字可读、风格和内容一致，自然补全留白。",
		PreviewURL:   "/skill-covers/mm-image-style-remix.webp",
		DefaultCount: 1, MinReferences: 1, MaxReferences: 1},
}

func dedicatedImageTemplate(id string) (ImageTemplate, bool) {
	for _, t := range dedicatedImageTemplates {
		if t.ID == id {
			return t, true
		}
	}
	return ImageTemplate{}, false
}

func isDedicatedImageTool(id string) bool { _, ok := dedicatedImageTemplate(id); return ok }

func (t ImageAdaptationTarget) validSize() bool {
	return t.Width >= 128 && t.Height >= 128 && t.Width <= 4096 && t.Height <= 4096 &&
		t.Width <= 8*t.Height && t.Height <= 8*t.Width
}

func validateImageTargets(input ImageToolInput) error {
	c := input.Creation
	if c.TemplateID != "image-resize" && c.TemplateID != "image-translate" {
		if len(c.Targets) > 0 {
			return ErrInvalid
		}
		return nil
	}
	if input.Count != len(c.Targets) || len(c.Targets) < 1 || len(c.Targets) > 8 || input.Style != nil {
		return ErrInvalid
	}
	seen := map[ImageAdaptationTarget]bool{}
	for _, t := range c.Targets {
		if c.TemplateID == "image-translate" {
			if !slices.Contains(translationLanguages, t.Language) ||
				t.Width != 0 || t.Height != 0 || t.Ratio != "" || t.Size != "" {
				return ErrInvalid
			}
		} else if !t.validSize() || t.Language != "" || (t.Ratio == "") == (t.Size == "") ||
			len(t.Ratio) > 16 || (t.Size != "" && !modelPixelSize.MatchString(t.Size)) {
			return ErrInvalid
		}
		// Deduplicate final dimensions independently of the model's input geometry.
		t.Ratio, t.Size = "", ""
		if seen[t] {
			return ErrInvalid
		}
		seen[t] = true
	}
	return nil
}

func applyImageTarget(in Input, c *ImageCreationSelection, index int, raw string) (Input, error) {
	in.toolTemplateJSON = raw
	if c == nil || len(c.Targets) == 0 {
		return in, nil
	}
	t := c.Targets[index]
	var snapshot ImageTemplateTaskSnapshot
	if err := json.Unmarshal([]byte(raw), &snapshot); err != nil {
		return in, err
	}
	snapshot.Targets = c.Targets
	snapshot.TargetIndex = index + 1
	b, err := json.Marshal(snapshot)
	if err != nil {
		return in, err
	}
	in.toolTemplateJSON = string(b)
	if t.Language != "" {
		in.Prompt += "\n目标语言：" + t.Language
	} else {
		in.Parameters = maps.Clone(in.Parameters)
		if in.Parameters == nil {
			in.Parameters = map[string]any{}
		}
		if t.Size != "" {
			in.Parameters["size"] = t.Size
		} else {
			in.Parameters["ratio"] = t.Ratio
		}
		in.Prompt += fmt.Sprintf("\n目标尺寸：%d × %d", t.Width, t.Height)
	}
	return in, nil
}

// Match the archived bitmap to the requested pixel dimensions after model recomposition.
func fitAdaptationOutput(data []byte, t ImageAdaptationTarget) ([]byte, error) {
	info, err := storage.Inspect(data)
	if err != nil || !t.validSize() {
		return nil, storage.ErrInvalid
	}
	if info.Width == t.Width && info.Height == t.Height {
		return data, nil
	}
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	box := source.Bounds()
	if box.Dx()*t.Height > box.Dy()*t.Width {
		w := max(1, box.Dy()*t.Width/t.Height)
		box.Min.X += (box.Dx() - w) / 2
		box.Max.X = box.Min.X + w
	} else {
		h := max(1, box.Dx()*t.Height/t.Width)
		box.Min.Y += (box.Dy() - h) / 2
		box.Max.Y = box.Min.Y + h
	}
	dest := image.NewNRGBA(image.Rect(0, 0, t.Width, t.Height))
	xdraw.ApproxBiLinear.Scale(dest, dest.Bounds(), source, box, xdraw.Src, nil)
	var out bytes.Buffer
	err = png.Encode(&out, dest)
	return out.Bytes(), err
}

func adaptArchivedImage(data []byte, snapshot string) ([]byte, error) {
	if snapshot == "" {
		return data, nil
	}
	var t ImageTemplateTaskSnapshot
	if err := json.Unmarshal([]byte(snapshot), &t); err != nil {
		return nil, err
	}
	if t.ID != "image-resize" {
		return data, nil
	}
	if t.TargetIndex < 1 || t.TargetIndex > len(t.Targets) {
		return nil, storage.ErrInvalid
	}
	return fitAdaptationOutput(data, t.Targets[t.TargetIndex-1])
}

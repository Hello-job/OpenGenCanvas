// Package imagetools owns the versioned canvas image instructions. Only recipe IDs,
// control values and the user's own description cross the browser boundary.
package imagetools

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

//go:embed presets.json
var presetBytes []byte

//go:embed adjustments.json
var adjustmentBytes []byte

var (
	presets        = load[map[string]string](presetBytes)
	adjustments    = load[map[string]map[string]string](adjustmentBytes)
	ErrRecipe      = errors.New("invalid_image_recipe")
	lightDirection = regexp.MustCompile(
		"^(top|bottom|front|back|left|right|((top|bottom)_)?((front|back)_)?(left|right)_45|" +
			"(top|bottom)_(front|back)_45)$",
	)
)

func load[T any](b []byte) T {
	var v T
	if err := json.Unmarshal(b, &v); err != nil {
		panic(err)
	}
	return v
}

type Camera struct {
	Enabled  *bool  `json:"enabled,omitempty"`
	Body     string `json:"body"`
	Lens     string `json:"lens"`
	Focal    string `json:"focal"`
	Aperture string `json:"aperture"`
}
type Face struct {
	Box     []int  `json:"box"`
	Emotion string `json:"emotion,omitempty"`
	Gaze    string `json:"gaze,omitempty"`
	Mouth   string `json:"mouth,omitempty"`
}
type Style struct {
	ID       string `json:"id"`
	Revision string `json:"revision"`
}

func (s *Style) Valid() bool {
	return s == nil || (len(s.ID) > 0 && len(s.ID) <= 128 && len(s.Revision) == 64)
}

type Recipe struct {
	Output  *Output           `json:"output,omitempty"`
	Style   *Style            `json:"style,omitempty"`
	ID      string            `json:"id"`
	Options map[string]string `json:"options,omitempty"`
	Faces   []Face            `json:"faces,omitempty"`
	Camera  *Camera           `json:"camera,omitempty"`
}

func (r *Recipe) Marker() string { return "[ImageTool:v1:" + r.ID + "]" }

func (r *Recipe) Mark(user string) string {
	if r == nil {
		return strings.TrimSpace(user)
	}
	return strings.TrimSpace(r.Marker() + "\n" + strings.TrimSpace(user))
}

func (r *Recipe) Valid() bool {
	if r == nil {
		return true
	}
	if r.ID == "emotion" && r.Output != nil {
		return false
	}
	if !r.Output.Valid() || !r.Style.Valid() {
		return false
	}
	_, err := r.instruction()
	if err != nil {
		return false
	}
	if r.Camera != nil {
		c := r.Camera
		return adjustments["body"][c.Body] != "" && adjustments["lens"][c.Lens] != "" &&
			slices.Contains([]string{
				"auto", "85mm", "135mm", "8mm", "14mm", "24mm", "35mm", "50mm", "75mm", "125mm",
			}, c.Focal) &&
			slices.Contains([]string{"auto", "f/1.4", "f/2", "f/4", "f/5.6", "f/8", "f/11"}, c.Aperture)
	}
	return true
}

// Resolve is called under the canvas lock before sealing the runtime snapshot.
// A marker typed into ordinary prose is never interpreted.
func (r *Recipe) Resolve(marked string, references int) (string, error) {
	if r == nil {
		return marked, nil
	}
	marker, user, _ := strings.Cut(marked, "\n")
	if marker != r.Marker() || !r.Valid() {
		return "", ErrRecipe
	}
	switch r.ID {
	case "portrait", "emotion", "enhance", "lighting", "multi-angle", "erase", "repaint":
		if references != 1 {
			return "", ErrRecipe
		}
	}
	instruction, err := r.instruction()
	if err != nil {
		return "", err
	}
	parts := []string{instruction}
	if r.Output != nil {
		parts = append(parts, r.Output.instruction())
	}
	if c := r.Camera; c != nil && (c.Enabled == nil || *c.Enabled) {
		parts = append(
			parts,
			fmt.Sprintf(
				"Camera body: %s. Lens: %s. Focal length: %s. Aperture: %s.",
				adjustments["body"][c.Body],
				adjustments["lens"][c.Lens],
				c.Focal,
				c.Aperture,
			),
		)
	}
	parts = append(parts, strings.TrimSpace(user))
	result := strings.TrimSpace(strings.Join(parts, "\n\n"))
	if result == "" {
		return "", ErrRecipe
	}
	return result, nil
}

func (r *Recipe) instruction() (string, error) {
	if r.ID != "emotion" && len(r.Faces) != 0 {
		return "", ErrRecipe
	}
	switch r.ID {
	case "portrait":
		return r.portrait()
	case "emotion":
		return r.emotion()
	case "multi-angle":
		return r.angle()
	case "lighting":
		return r.lighting()
	}
	if len(r.Options) != 0 {
		return "", ErrRecipe
	}
	if preset, ok := presets[r.ID]; ok {
		return preset, nil
	}
	switch r.ID {
	case "custom":
		return "", nil
	case "enhance":
		return "请基于参考图增强细节、清晰度和质感，不改变主体构图。", nil
	case "erase":
		return "Naturally fill the transparent area with the surrounding environment. " +
			"Remove the marked objects. Preserve all other pixels and do not introduce new objects.", nil
	case "repaint":
		return "Naturally redraw only the transparent-channel area of the reference. " +
			"Keep its original content outside the edited area.", nil
	case "expand":
		return "自然延展画面，保持原图内容、风格与光线一致。", nil
	case "cutout":
		return "拆出图中的主要主体，保留透明背景。", nil
	case "layers":
		return "拆分主体并保留干净背景。", nil
	case "layer-redraw":
		return "Redraw the selected transparent layer. Preserve the original alpha boundary and canvas size.", nil
	}
	return "", ErrRecipe
}

func (r *Recipe) portrait() (string, error) {
	keys := []string{"personSceneFusion", "lightingFusion", "skin", "texture", "sharpness"}
	if len(r.Options) != len(keys) {
		return "", ErrRecipe
	}
	parts := []string{"基于参考图调节人像质感。保持身份、五官、服装、姿势、构图和原画幅。"}
	for _, k := range keys {
		v := adjustments[k][r.Options[k]]
		if v == "" {
			return "", ErrRecipe
		}
		parts = append(parts, v)
	}
	return strings.Join(parts, "\n"), nil
}

func (r *Recipe) emotion() (string, error) {
	if len(r.Options) != 0 || len(r.Faces) == 0 || len(r.Faces) > 12 {
		return "", ErrRecipe
	}
	parts := []string{"仅调整以下选中人物的人脸，坐标为原图归一化的千分比。严格保留每人的身份、脸型、遮挡、头部朝向和肤色，保留背景和未选中人物。"}
	for _, f := range r.Faces {
		b := f.Box
		if len(b) != 4 || b[0] < 0 || b[1] < 0 || b[2] > 1000 || b[3] > 1000 || b[0] >= b[2] || b[1] >= b[3] {
			return "", ErrRecipe
		}
		if f.Emotion == "" && f.Gaze == "" && f.Mouth == "" || f.Emotion != "" && (f.Gaze != "" || f.Mouth != "") {
			return "", ErrRecipe
		}
		desc := []string{fmt.Sprintf("<bbox>%d %d %d %d</bbox>", b[0], b[1], b[2], b[3])}
		for i, id := range []string{f.Emotion, f.Gaze, f.Mouth} {
			if id == "" {
				continue
			}
			phrase := adjustments[[]string{"emotion", "gaze", "mouth"}[i]][id]
			if phrase == "" {
				return "", ErrRecipe
			}
			desc = append(desc, phrase)
		}
		parts = append(parts, strings.Join(desc, " "))
	}
	return strings.Join(parts, "\n"), nil
}

func number(s string, min, max float64) (float64, bool) {
	v, err := strconv.ParseFloat(s, 64)
	return v, err == nil && !math.IsNaN(v) && v >= min && v <= max
}
func (r *Recipe) angle() (string, error) {
	o := r.Options
	yaw, y := number(o["yaw"], -90, 90)
	pitch, p := number(o["pitch"], -45, 45)
	zoom, z := number(o["forward"], 0, 1)
	wide := o["wide"]
	if len(o) != 4 || !y || !p || !z || (wide != "true" && wide != "false") {
		return "", ErrRecipe
	}
	return angleText(yaw, pitch, zoom, wide), nil
}
func (r *Recipe) lighting() (string, error) {
	o := r.Options
	power, p := number(o["brightness"], 0, 100)
	temp, t := number(o["kelvin"], 2500, 10000)
	rim := o["rim"]
	if len(o) != 5 || !p || !t || !lightDirection.MatchString(o["angle"]) ||
		!lightDirection.MatchString(o["rimAngle"]) ||
		(rim != "true" && rim != "false") {
		return "", ErrRecipe
	}
	return lightText(power, temp, o["angle"], o["rimAngle"], rim == "true"), nil
}

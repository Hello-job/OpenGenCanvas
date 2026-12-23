package canvas

import (
	_ "embed"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

//go:embed cinema_styles.json
var cinemaStyleData []byte

type cinemaStylePreset struct {
	Name   string
	Visual string
	Color  string
}

var cinemaStylePresets = loadCinemaStylePresets()

func loadCinemaStylePresets() map[string]cinemaStylePreset {
	var entries []cinemaStylePreset
	if err := json.Unmarshal(cinemaStyleData, &entries); err != nil {
		panic("invalid embedded cinema styles")
	}
	presets := make(map[string]cinemaStylePreset, len(entries))
	for _, entry := range entries {
		if !cinemaLabel(entry.Name) || entry.Visual == "" || entry.Color == "" || presets[entry.Name].Name != "" {
			panic("invalid embedded cinema style")
		}
		presets[entry.Name] = entry
	}
	return presets
}

type CinemaLook struct {
	Style   string         `json:"style,omitempty"`
	Palette *CinemaPalette `json:"palette,omitempty"`
	Video   *CinemaVideo   `json:"video,omitempty"`
}

type CinemaPalette struct {
	Strength *int     `json:"strength,omitempty"`
	Name     string   `json:"name"`
	Colors   []string `json:"colors"`
}

var cinemaColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func cinemaLabel(s string) bool {
	return s != "" && strings.TrimSpace(s) == s && utf8.RuneCountInString(s) <= 64 &&
		strings.IndexFunc(s, unicode.IsControl) == -1
}

func (look *CinemaLook) valid(n Node) bool {
	if look == nil {
		return true
	}
	if n.Type != "image" && n.Type != "video" {
		return false
	}
	if n.Data.ImageOperation != nil || n.Data.Repaint != nil ||
		n.Data.LayerComposition != nil || n.Data.ImageEditor != nil {
		return false
	}
	if look.Style != "" && !cinemaLabel(look.Style) {
		return false
	}
	if look.Video != nil && (n.Type != "video" || !look.Video.valid()) {
		return false
	}
	p := look.Palette
	if p == nil {
		return look.Style != "" || look.Video != nil
	}
	if !cinemaLabel(p.Name) || len(p.Colors) == 0 || len(p.Colors) > 8 {
		return false
	}
	if p.Strength != nil && (n.Type != "video" || !cinemaPercent(p.Strength)) {
		return false
	}
	for _, color := range p.Colors {
		if !cinemaColor.MatchString(color) {
			return false
		}
	}
	return true
}

func (p *CinemaPalette) enabled() bool {
	return p != nil && (p.Strength == nil || *p.Strength != 0)
}

func (look *CinemaLook) directions() []string {
	if look == nil {
		return nil
	}
	parts := look.Video.directions()
	if p := look.Palette; p.enabled() {
		text := "配色：" + p.Name + "（" + strings.Join(p.Colors, "、") + "）"
		if p.Strength != nil {
			text += "，强度 " + strconv.Itoa(*p.Strength) + "%"
		}
		parts = append(parts, text)
	}
	if look.Style != "" {
		parts = append(parts, "画面风格："+look.Style)
	}
	return parts
}

func (look *CinemaLook) styleDirection() string {
	if look == nil {
		return ""
	}
	preset := cinemaStylePresets[look.Style]
	if look.Palette.enabled() {
		return preset.Visual
	}
	return preset.Visual + preset.Color
}

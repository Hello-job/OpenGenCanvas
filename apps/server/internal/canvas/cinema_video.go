package canvas

import (
	_ "embed"
	"encoding/json"
	"fmt"
)

// The web editor uses this same catalog to preview the authoritative prompt.
//
//go:embed cinema_video.json
var videoDirectionData []byte

var videoDirections = func() map[string]map[string]string {
	var catalog map[string]map[string]string
	if err := json.Unmarshal(videoDirectionData, &catalog); err != nil {
		panic(err)
	}
	return catalog
}()

type CinemaVideo struct {
	Genre    string        `json:"genre,omitempty"`
	Era      string        `json:"era,omitempty"`
	Pace     string        `json:"pace,omitempty"`
	Camera   string        `json:"camera,omitempty"`
	Lens     string        `json:"lens,omitempty"`
	Aperture string        `json:"aperture,omitempty"`
	Lighting string        `json:"lighting,omitempty"`
	Lights   []CinemaLight `json:"lights,omitempty"`
}

type CinemaLight struct {
	// Older canvases carry a light position. Keep it readable without using it for generation.
	Direction  string `json:"direction,omitempty"`
	Color      string `json:"color"`
	Brightness *int   `json:"brightness"`
	Diffusion  *int   `json:"diffusion"`
	X          *int   `json:"x,omitempty"`
	Y          *int   `json:"y,omitempty"`
}

func cinemaPercent(n *int) bool { return n != nil && *n >= 0 && *n <= 100 }

func (v *CinemaVideo) choices() [][2]string {
	return [][2]string{
		{"genre", v.Genre}, {"era", v.Era}, {"pace", v.Pace},
		{"camera", v.Camera}, {"lens", v.Lens}, {"aperture", v.Aperture},
		{"lighting", v.Lighting},
	}
}

func (v *CinemaVideo) valid() bool {
	if v.Lights != nil && (len(v.Lights) < 1 || len(v.Lights) > 2 || v.Lighting != "") {
		return false
	}
	for _, l := range v.Lights {
		if (l.Direction != "" && videoDirections["direction"][l.Direction] == "") ||
			!cinemaColor.MatchString(l.Color) ||
			!cinemaPercent(l.Brightness) || !cinemaPercent(l.Diffusion) ||
			((l.X != nil || l.Y != nil) && (l.Direction == "" || !cinemaPercent(l.X) || !cinemaPercent(l.Y))) {
			return false
		}
	}
	selected := len(v.Lights) > 0
	for _, choice := range v.choices() {
		if choice[1] != "" {
			if videoDirections[choice[0]][choice[1]] == "" {
				return false
			}
			selected = true
		}
	}
	return selected
}

func (v *CinemaVideo) directions() []string {
	if v == nil {
		return nil
	}
	var parts []string
	for _, choice := range v.choices() {
		if text := videoDirections[choice[0]][choice[1]]; text != "" {
			parts = append(parts, text+"。")
		}
	}
	for i, l := range v.Lights {
		parts = append(parts, fmt.Sprintf("灯光 %d：%s，亮度 %d%%，漫射 %d%%。",
			i+1, l.Color, *l.Brightness, *l.Diffusion))
	}
	return parts
}

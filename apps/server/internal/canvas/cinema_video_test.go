package canvas

import (
	"strings"
	"testing"
)

func TestCinemaVideo(t *testing.T) {
	zero, full, high := 0, 100, 101
	light := CinemaLight{Color: "#aabbcc", Brightness: &zero, Diffusion: &full}
	other := CinemaLight{Direction: "back", Color: "#123456", Brightness: &full, Diffusion: &zero}
	look := &CinemaLook{
		Video: &CinemaVideo{
			Era:      "1990s",
			Pace:     "Chaotic",
			Lens:     "Warm Vintage",
			Aperture: "f/4 Moderate",
			Lights:   []CinemaLight{light, other},
		},
	}
	if !look.valid(Node{Type: "video"}) || look.valid(Node{Type: "image"}) {
		t.Fatal("only video nodes can carry video settings")
	}
	want := []string{
		"20 世纪 90 年代的服装、道具与布景。",
		"快速跳切，交替使用长短不一的镜头。",
		"暖调复古镜头，低反差与柔和焦外。",
		"f/4 中等景深，背景轻微虚化。",
		"灯光 1：#aabbcc，亮度 0%，漫射 100%。",
		"灯光 2：#123456，亮度 100%，漫射 0%。",
	}
	if got := strings.Join(look.directions(), "\n"); got != strings.Join(want, "\n") {
		t.Fatalf("unexpected video directions: %s", got)
	}
	invalid := light
	invalid.Brightness = &high
	for _, v := range []CinemaVideo{
		{}, {Genre: "unknown"}, {Lens: "Modern"}, {Era: "1990"}, {Lights: []CinemaLight{}},
		{Lighting: "Window", Lights: []CinemaLight{light}}, {Lights: []CinemaLight{light, other, light}},
		{Lights: []CinemaLight{invalid}}, {Lights: []CinemaLight{{Direction: "front", Color: "#123456"}}},
	} {
		if v.valid() {
			t.Fatalf("unexpectedly allowed invalid config: %+v", v)
		}
	}
}

func TestViewfinderSettings(t *testing.T) {
	low, high, invalid := 0, 100, 101
	l := CinemaLight{Direction: "right", Color: "#ffedba", Brightness: &high, Diffusion: &low, X: &high, Y: &low}
	v := &CinemaVideo{Lights: []CinemaLight{l}}
	p := &CinemaPalette{Name: "Warm", Colors: []string{"#ffaaee"}, Strength: &low}
	look := &CinemaLook{Video: v, Palette: p}
	node := Node{Type: "video"}
	if !look.valid(node) || strings.Join(look.directions(), "") != "灯光 1：#ffedba，亮度 100%，漫射 0%。" {
		t.Fatal("legacy light positions and disabled palettes must not affect generation")
	}
	v.Lights[0].Direction = "unknown"
	if look.valid(node) {
		t.Fatal("invalid legacy direction")
	}
	v.Lights[0].Direction = "right"
	v.Lights[0].Y = nil
	if look.valid(node) {
		t.Fatal("incomplete position")
	}
	v.Lights[0].Y = &invalid
	if look.valid(node) {
		t.Fatal("invalid position")
	}
	look.Video = &CinemaVideo{Lighting: "Soft cross"}
	p.Strength = &invalid
	if look.valid(node) {
		t.Fatal("invalid intensity")
	}
	p.Strength = nil
	if !look.valid(node) || look.directions()[0] != "两侧柔光交叉照明，阴影自然过渡。" {
		t.Fatal("legacy preset")
	}
}

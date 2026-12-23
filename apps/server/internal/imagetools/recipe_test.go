package imagetools

import (
	"bytes"
	"image"
	"image/color"
	"image/gif"
	"image/png"
	"strings"
	"testing"
)

func TestPrivateCanvasRecipes(t *testing.T) {
	if len(presets) != 14 {
		t.Fatalf("preset count %d", len(presets))
	}
	for id, template := range presets {
		r := &Recipe{ID: id}
		p, e := r.Resolve(r.Mark("保持构图"), 1)
		if e != nil || !strings.Contains(p, template) || !strings.HasSuffix(p, "保持构图") {
			t.Fatal(id, e)
		}
	}
	fake := (&Recipe{ID: "enhance"}).Mark("x")
	p, e := (*Recipe)(nil).Resolve(fake, 0)
	if e != nil || p != fake {
		t.Fatal("plain user marker was expanded")
	}
	if _, e := (&Recipe{ID: "portrait"}).Resolve(fake, 1); e == nil {
		t.Fatal("mismatched marker accepted")
	}
	for _, r := range []*Recipe{
		{ID: "missing"}, {ID: "enhance", Options: map[string]string{"prompt": "private"}},
		{ID: "emotion", Faces: []Face{{Box: []int{2, 1, 1, 8}, Gaze: "left"}}},
		{ID: "custom", Camera: &Camera{Body: "bogus"}},
	} {
		if r.Valid() {
			t.Fatal("invalid recipe", r)
		}
	}
	camera := &Camera{Body: "arri_alexa_65", Lens: "cooke_speed_panchro", Focal: "125mm", Aperture: "f/4"}
	cameraRecipe := &Recipe{ID: "custom", Camera: camera}
	legacy, err := cameraRecipe.Resolve(cameraRecipe.Mark("forest"), 0)
	if err != nil || !strings.Contains(legacy, "Camera body:") {
		t.Fatal("legacy camera must stay enabled", err)
	}
	off := false
	camera.Enabled = &off
	inactive, err := cameraRecipe.Resolve(cameraRecipe.Mark("forest"), 0)
	if err != nil || inactive != "forest" {
		t.Fatal("inactive camera altered the prompt", err)
	}
	light := &Recipe{
		ID: "lighting",
		Options: map[string]string{
			"angle":      "left",
			"rim":        "false",
			"rimAngle":   "top_back_45",
			"kelvin":     "3200",
			"brightness": "25",
		},
	}
	p, e = light.Resolve(light.Mark(""), 1)
	for _, part := range []string{
		"camera-left", "-1.00 EV", "Do not add rim lighting", "framing completely unchanged",
	} {
		if e != nil || !strings.Contains(p, part) {
			t.Fatal("lighting", part, e)
		}
	}
	angle := &Recipe{
		ID:      "multi-angle",
		Options: map[string]string{"yaw": "-60", "pitch": "25", "forward": "0.8", "wide": "true"},
	}
	p, e = angle.Resolve(angle.Mark(""), 1)
	for _, part := range []string{"CAMERA YAW -60", "CAMERA PITCH +25", "8/10", "Wide-angle lens"} {
		if e != nil || !strings.Contains(p, part) {
			t.Fatal("angle", part, e)
		}
	}
	emotion := &Recipe{
		ID: "emotion",
		Faces: []Face{
			{Box: []int{1, 2, 499, 550}, Gaze: "up", Mouth: "smile"},
			{Box: []int{501, 220, 849, 600}, Emotion: "emotion-0-0"},
		},
	}
	p, e = emotion.Resolve(emotion.Mark(""), 1)
	if e != nil || !strings.Contains(p, "<bbox>501 220 849 600</bbox>") {
		t.Fatal("faces", e)
	}
}
func TestFormattedImageFiles(t *testing.T) {
	im := image.NewRGBA(image.Rect(0, 0, 16, 8))
	for y := 0; y < 8; y++ {
		for x := 0; x < 16; x++ {
			c := color.RGBA{255, 0, 0, 255}
			if x >= 8 {
				c = color.RGBA{0, 0, 255, 255}
			}
			im.Set(x, y, c)
		}
	}
	var b bytes.Buffer
	if err := png.Encode(&b, im); err != nil {
		t.Fatal(err)
	}
	for _, o := range []*Output{{Format: "svg"}, {Format: "gif", Frames: 2, Delay: 200}} {
		data, m, w, h, e := o.Encode(b.Bytes())
		if e != nil || w <= 0 || h <= 0 {
			t.Fatal(e)
		}
		pngBytes, mime, e := ReferencePNG(data, m)
		if e != nil || mime != "image/png" {
			t.Fatal("cannot reuse", m, e)
		}
		if _, e := png.Decode(bytes.NewReader(pngBytes)); e != nil {
			t.Fatal(e)
		}
		if o.Format == "gif" {
			a, e := gif.DecodeAll(bytes.NewReader(data))
			if e != nil || len(a.Image) != 2 || a.Delay[1] != 20 || a.Image[0].At(0, 0) == a.Image[1].At(0, 0) {
				t.Fatal("invalid animation", e)
			}
		}
		if o.Format == "svg" && (!bytes.Contains(data, []byte("<rect")) || bytes.Contains(data, []byte("base64"))) {
			t.Fatal("expected vector paths")
		}
	}
}

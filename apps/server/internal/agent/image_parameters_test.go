package agent

import (
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestApplyImageParameters(t *testing.T) {
	for _, tc := range []struct {
		name, kind string
		selected   *ImageParameters
		ratio      string
		resolution string
	}{
		{"user choices win", "image", &ImageParameters{Ratio: "16:9", Resolution: "4K"}, "16:9", "4K"},
		{"partial choices", "image", &ImageParameters{Ratio: "16:9"}, "16:9", "2K"},
		{"historical run", "image", nil, "1:1", "2K"},
		{"video unchanged", "video", &ImageParameters{Ratio: "16:9", Resolution: "4K"}, "1:1", "2K"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parameters := map[string]any{"ratio": "1:1", "resolution": "2K", "seed": 42}
			applyImageParameters(tc.kind, MediaSelection{ImageParameters: tc.selected}, parameters)
			if parameters["ratio"] != tc.ratio || parameters["resolution"] != tc.resolution ||
				parameters["seed"] != 42 {
				t.Fatal("unexpected effective parameters", parameters)
			}
		})
	}
}

func TestImageBackgroundBelongsToNode(t *testing.T) {
	model := models.PublicModel{
		Fields: []models.Field{
			{
				Key:     "background",
				Kind:    "choices",
				Default: "opaque",
				Options: []models.Option{{Value: "opaque"}, {Value: "transparent"}},
			},
		},
	}
	legacy := &ImageParameters{Background: "opaque"}
	for _, input := range []*ImageParameters{nil, legacy} {
		frozen, err := freezeImageParameters(input, model)
		if err != nil {
			t.Fatal(err)
		}
		params := map[string]any{"background": "transparent"}
		applyImageParameters("image", MediaSelection{ImageParameters: frozen}, params)
		if params["background"] != "transparent" || frozen.Background != "" {
			t.Fatal("new run overrode node background", params)
		}
	}
	params := map[string]any{"background": "transparent"}
	applyImageParameters("image", MediaSelection{ImageParameters: legacy}, params)
	if params["background"] != "opaque" {
		t.Fatal("historical run lost its frozen choice")
	}
}

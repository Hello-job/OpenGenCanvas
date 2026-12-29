package generation

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestImageResizeSizeModels(t *testing.T) {
	targets := []ImageAdaptationTarget{
		{Width: 1200, Height: 1200, Size: "1200x1200"},
		{Width: 270, Height: 480, Size: "864x1536"},
	}
	creation := &ImageCreationSelection{TemplateID: "image-resize", Targets: targets}
	if err := validateImageTargets(ImageToolInput{Creation: creation, Count: len(targets)}); err != nil {
		t.Fatal(err)
	}
	var source bytes.Buffer
	if err := png.Encode(&source, image.NewNRGBA(image.Rect(0, 0, 64, 64))); err != nil {
		t.Fatal(err)
	}
	tested := 0
	for _, model := range models.Catalog() {
		if model.ID != "openai-compatible:gpt-image-2.6-flare" &&
			model.ID != "openai-compatible:gpt-image-2.6-sunburst" {
			continue
		}
		tested++
		params := map[string]any{}
		for _, field := range model.Fields {
			params[field.Key] = field.Default
		}
		for i, target := range targets {
			got, err := applyImageTarget(Input{Parameters: params}, creation, i, `{"id":"image-resize"}`)
			if err != nil {
				t.Fatal(err)
			}
			if got.Parameters["size"] != target.Size || params["size"] != "1024x1024" {
				t.Fatalf("incorrect or shared parameters at slot %d: %v", i, got.Parameters)
			}
			if err := models.ValidateParameters(model.PublicModel, got.Parameters); err != nil {
				t.Fatalf("%s rejected parameters %v: %v", model.ID, got.Parameters, err)
			}
			var snapshot ImageTemplateTaskSnapshot
			if err := json.Unmarshal([]byte(got.toolTemplateJSON), &snapshot); err != nil ||
				snapshot.TargetIndex != i+1 || len(snapshot.Targets) != len(targets) || snapshot.Targets[i] != target {
				t.Fatalf("incorrect snapshot for slot %d: %s", i, got.toolTemplateJSON)
			}
			if i == 1 {
				output, err := adaptArchivedImage(source.Bytes(), got.toolTemplateJSON)
				if err != nil {
					t.Fatal(err)
				}
				config, err := png.DecodeConfig(bytes.NewReader(output))
				if err != nil || config.Width != target.Width || config.Height != target.Height {
					t.Fatalf("expected final dimensions %dx%d, got %+v: %v", target.Width, target.Height, config, err)
				}
			}
		}
	}
	if tested != 2 {
		t.Fatalf("expected both size models, tested %d", tested)
	}
}

func TestImageResizeTargetValidation(t *testing.T) {
	resize := ImageAdaptationTarget{Width: 320, Height: 320, Size: "1024x1024"}
	for _, test := range []struct {
		template string
		targets  []ImageAdaptationTarget
	}{
		{"image-resize", []ImageAdaptationTarget{{Width: 320, Height: 320}}},
		{"image-resize", []ImageAdaptationTarget{{Width: 320, Height: 320, Ratio: "1:1", Size: "1024x1024"}}},
		{"image-resize", []ImageAdaptationTarget{{Width: 320, Height: 320, Size: "auto"}}},
		{"image-resize", []ImageAdaptationTarget{resize, {Width: 320, Height: 320, Size: "2048x2048"}}},
		{"image-translate", []ImageAdaptationTarget{{Language: "英文", Size: "1024x1024"}}},
	} {
		c := &ImageCreationSelection{TemplateID: test.template, Targets: test.targets}
		if validateImageTargets(ImageToolInput{Creation: c, Count: len(c.Targets)}) == nil {
			t.Errorf("accepted invalid %s targets: %v", test.template, test.targets)
		}
	}
	legacy := &ImageCreationSelection{TemplateID: "image-resize", Targets: []ImageAdaptationTarget{
		{Width: 320, Height: 320, Ratio: "1:1"},
	}}
	if err := validateImageTargets(ImageToolInput{Creation: legacy, Count: 1}); err != nil {
		t.Fatal(err)
	}
	got, err := applyImageTarget(Input{}, legacy, 0, `{"id":"image-resize"}`)
	if err != nil || got.Parameters["ratio"] != "1:1" || len(got.Parameters) != 1 {
		t.Fatalf("legacy ratio parameters changed: %v, %v", got.Parameters, err)
	}
}

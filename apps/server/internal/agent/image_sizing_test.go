package agent

import (
	"slices"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestImageSizing(t *testing.T) {
	var model models.PublicModel
	for _, template := range models.Catalog() {
		if template.ID == "openai-compatible:gpt-image-2.6-flare" {
			model = template.PublicModel
			break
		}
	}
	model.CanGenerate = true
	catalog := []models.PublicModel{model}
	var options MediaOptions
	options.addSkillCandidates(catalog)
	ratios := mediaModelSummaries(catalog, options)[0].ImageRatios
	if !slices.Contains(ratios, "9:16") || !slices.Contains(ratios, "16:9") {
		t.Fatal("missing supported ratios", ratios)
	}
	sizing := imageSizingFor(model)
	for _, tc := range []struct {
		params map[string]any
		want   string
	}{
		{map[string]any{"ratio": "16:9"}, "1536x864"},
		{map[string]any{"ratio": "9:16", "resolution": "2K"}, "1152x2048"},
		{map[string]any{"ratio": "3:2", "resolution": "4K"}, "3504x2336"},
		{map[string]any{"size": "1600x960"}, "1600x960"},
		{map[string]any{"size": "auto"}, "auto"},
	} {
		tc.params["quality"] = "high"
		in := mediaToolInput{Kind: "image", Parameters: tc.params}
		if matchSkillModel(catalog, options, in, 0) != model.ID {
			t.Fatalf("model lookup rejected %v", tc.params)
		}
		resolved, ok := sizing.resolve(tc.params, true)
		if !ok || resolved["size"] != tc.want || resolved["quality"] != "high" ||
			resolved["ratio"] != nil || resolved["resolution"] != nil {
			t.Fatalf("unexpected parameters for %v: %v", tc.params, resolved)
		}
	}
	if _, ok := sizing.resolve(nil, false); !ok {
		t.Fatal("legacy run or configured node lost inherited size")
	}
	for _, invalid := range []map[string]any{
		nil, {"resolution": "2K"}, {"ratio": "7:1"}, {"ratio": "1:1", "resolution": "8K"},
		{"ratio": "16:9", "size": "1024x1024"},
	} {
		if _, ok := sizing.resolve(invalid, true); ok {
			t.Fatalf("accepted missing or conflicting dimensions %v", invalid)
		}
	}
}

package agent

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestMediaSelectionsPreserveExplicitEmpty(t *testing.T) {
	legacy := &MediaSelection{ID: "legacy", Revision: "r1"}
	if got := (MediaOptions{Image: legacy}).selections("image"); len(got) != 1 || got[0] != *legacy {
		t.Fatal("legacy selection lost", got)
	}
	empty := []MediaSelection{}
	options := MediaOptions{PermissionMode: "manual", Image: legacy, ImageModels: &empty, VideoModels: &empty}
	data, err := json.Marshal(options)
	if err != nil {
		t.Fatal(err)
	}
	var restored MediaOptions
	if err := json.Unmarshal(data, &restored); err != nil {
		t.Fatal(err)
	}
	if restored.ImageModels == nil || restored.VideoModels == nil || len(restored.selections("image")) != 0 || len(restored.selections("video")) != 0 {
		t.Fatal("explicit deselection was not preserved", string(data))
	}
}

func TestSkillCandidatesRespectExplicitPreferences(t *testing.T) {
	catalog := []models.PublicModel{
		{ID: "other", Revision: "1", Kind: "image", CanGenerate: true},
		{ID: "chosen", Revision: "1", Kind: "image", CanGenerate: true},
		{ID: "video", Revision: "1", Kind: "video", CanGenerate: true},
		{ID: "audio", Revision: "1", Kind: "audio", CanGenerate: true},
	}
	chosen := MediaSelection{ID: "chosen", Revision: "1"}
	for _, o := range []MediaOptions{
		{Image: &chosen}, {ImageModels: &[]MediaSelection{chosen}},
	} {
		o.VideoModels = &[]MediaSelection{}
		o.addSkillCandidates(catalog)
		if len(o.selections("image")) != 1 || len(o.selections("audio"))+len(o.selections("video")) != 0 {
			t.Fatalf("unexpected candidates: %+v", o)
		}
		in := mediaToolInput{Kind: "image"}
		if got := matchSkillModel(catalog, o, in, 0); got != "chosen" {
			t.Fatalf("lost explicit selection: %s", got)
		}
		catalog[1].Revision = "2"
		if matchSkillModel(catalog, o, in, 0) != "" {
			t.Fatal("replaced stale selection")
		}
		catalog[1].Revision = "1"
	}
}

func TestSkillMatchUsesPublishedCapabilities(t *testing.T) {
	catalog := []models.PublicModel{
		{ID: "disabled", Revision: "1", Kind: "video", MaxImages: 1},
		{ID: "text", Revision: "1", Kind: "video", CanGenerate: true},
		{ID: "reference", Revision: "1", Kind: "video", CanGenerate: true, MaxImages: 1},
		{ID: "long", Revision: "1", Kind: "video", CanGenerate: true, MaxImages: 1, Fields: []models.Field{
			{Key: "duration", Kind: "choices", Default: "5", Options: []models.Option{{Value: "5"}, {Value: "10"}}}},
			Variants: []models.SelectionVariant{{Images: 1,
				Fields: map[string]models.ParameterOverride{"duration": {Allowed: []any{"10"}}}}}},
		{ID: "needs-video", Revision: "1", Kind: "video", CanGenerate: true, MinVideos: 1},
	}
	var o MediaOptions
	o.addSkillCandidates(catalog)
	if got := len(o.selections("video")); got != 3 {
		t.Fatalf("unexpected candidate count %d", got)
	}
	in := mediaToolInput{Kind: "video"}
	if got := matchSkillModel(catalog, o, in, 1); got != "reference" {
		t.Fatal(got)
	}
	in.Parameters = map[string]any{"duration": "10"}
	if got := matchSkillModel(catalog, o, in, 1); got != "long" {
		t.Fatal(got)
	}
	in.Parameters["duration"] = "5"
	if got := matchSkillModel(catalog, o, in, 1); got != "" {
		t.Fatalf("unsupported combination matched %s", got)
	}
}

func TestSkillMatchRespectsLockedRatio(t *testing.T) {
	model := models.PublicModel{ID: "portrait", Revision: "1", Kind: "image", CanGenerate: true, Fields: []models.Field{
		{Key: "ratio", Kind: "choices", Default: "9:16", Options: []models.Option{{Value: "9:16"}}}}}
	o := MediaOptions{Image: &MediaSelection{ID: "portrait", Revision: "1",
		ImageParameters: &ImageParameters{Ratio: "9:16"}}}
	in := mediaToolInput{Kind: "image", Parameters: map[string]any{"ratio": "16:9"}}
	if got := matchSkillModel([]models.PublicModel{model}, o, in, 0); got != "portrait" {
		t.Fatal(got)
	}
}

func TestOrdinaryRunRequiresExplicitMediaChoice(t *testing.T) {
	selections := []MediaSelection{{ID: "one"}, {ID: "two"}}
	for _, run := range []Run{{}, {SkillID: "selected", ExecutionSource: "connector"}} {
		input := mediaToolInput{Kind: "image"}
		if model, code := selectRunMediaModel(&run, &input, nil, selections, 0); model != nil ||
			code != "media_model_choice_required" {
			t.Fatal("ambiguous selection accepted", model, code)
		}
	}
}

package models

import (
	"encoding/json"
	"os"
	"slices"
	"testing"
)

func TestSeedreamProReviewedRatios(t *testing.T) {
	m, ok := template("apimart:seedream-5-0-pro")
	if !ok || m.Revision == "apimart-2026-10-26-v2" {
		t.Fatal("reviewed contract must publish a new revision")
	}
	for _, field := range m.Fields {
		if field.Key != "ratio" {
			continue
		}
		want := map[any]bool{"auto": true, "1:1": true, "4:3": true, "3:4": true, "16:9": true, "9:16": true, "3:2": true, "2:3": true, "2:1": true, "1:2": true, "21:9": true}
		for _, option := range field.Options {
			if !want[option.Value] {
				t.Fatalf("unsupported or duplicate ratio: %v", option.Value)
			}
			delete(want, option.Value)
		}
		if len(want) != 0 {
			t.Fatal("reviewed ratios missing", want)
		}
		return
	}
	t.Fatal("ratio contract missing")
}

func TestAPIMartCatalogContracts(t *testing.T) {
	ids := map[string]bool{}
	counts := map[string]int{}
	for _, t0 := range Catalog() {
		if ids[t0.ID] {
			t.Fatalf("duplicate template %s", t0.ID)
		}
		ids[t0.ID] = true
		if t0.Provider != "apimart" {
			continue
		}
		counts[t0.Kind]++
		p := t0.Execution
		if p == nil || p.MinImages > p.MaxImages || p.MaxImages > 4 || p.PromptLimit < 1 {
			t.Fatalf("invalid input contract for %s", t0.ID)
		}
		parameters := map[string]any{}
		for _, field := range t0.Fields {
			if p.Parameters[field.Key] == "" {
				t.Fatalf("unmapped parameter %s/%s", t0.ID, field.Key)
			}
			parameters[field.Key] = field.Default
		}
		if err := validateMediaCombination(t0, parameters); err != nil {
			t.Fatalf("invalid defaults for %s", t0.ID)
		}
	}
	if counts["image"] < 46 || counts["video"] < 48 {
		t.Fatal("APIMart catalog unexpectedly shrank", counts)
	}
}

func TestMediaPresentationPreservesExplicitTemplateFamily(t *testing.T) {
	for id, want := range map[string]string{
		"apimart:gemini-2.5-flash-image-preview": "nano-banana",
		"apimart:gemini-nano-banana-2.1":         "nano-banana",
		"apimart:gpt-4o-mini-tts":                "openai",
	} {
		entry, ok := template(id)
		if !ok {
			t.Fatalf("missing template %s", id)
		}
		model := entry.PublicModel
		model.Name = "Renamed model"
		_, icon := describeMedia(id, model)
		if icon != want {
			t.Errorf("%s: got icon %s, want %s", id, icon, want)
		}
	}
}

func TestAPIMartCombinationValidation(t *testing.T) {
	cases := []struct {
		id         string
		parameters map[string]any
		valid      bool
	}{
		{"apimart:MiniMax-Hailuo-2.3", map[string]any{"resolution": "1080p", "duration": float64(10)}, false},
		{"apimart:MiniMax-Hailuo-2.3", map[string]any{"resolution": "1080p", "duration": float64(6)}, true},
		{"apimart:kling-v2-6", map[string]any{"mode": "std", "audio": true}, false},
		{"apimart:kling-v2-6", map[string]any{"mode": "pro", "audio": true}, true},
	}
	for _, c := range cases {
		t.Run(c.id, func(t *testing.T) {
			m, ok := template(c.id)
			if !ok {
				t.Fatal("missing template")
			}
			if (validateMediaCombination(m, c.parameters) == nil) != c.valid {
				t.Fatal("unsupported combination accepted or valid combination rejected")
			}
		})
	}
}

func historicalChatPresets(t *testing.T) []ChatPreset {
	t.Helper()
	raw, err := os.ReadFile("chat_presets.json")
	if err != nil {
		t.Fatal(err)
	}
	var rows []ChatPreset
	if err := json.Unmarshal(raw, &rows); err != nil {
		t.Fatal(err)
	}
	return rows
}

func TestAPIMartChatPresetsExcludeNonChatEndpoints(t *testing.T) {
	presets := historicalChatPresets(t)
	if len(presets) < 144 {
		t.Fatal("missing text models")
	}
	seen := map[string]bool{}
	for _, p := range presets {
		if seen[p.ID] {
			t.Fatal("duplicate preset", p.ID)
		}
		seen[p.ID] = true
		if err := validateChatConfig(p.Config, false); err != nil {
			t.Fatal(p.ID, err)
		}
	}
	if seen["text-embedding-3-small"] || seen["gpt-4o-transcribe"] {
		t.Fatal("non-chat endpoint advertised as a text model")
	}
}

func TestAPIMartLayerModels(t *testing.T) {
	for _, id := range []string{"apimart:gemini-nano-banana-3", "apimart:seedream-5-0-pro"} {
		m, ok := template(id)
		if !ok || !executable(m) || !CuratedSelection("image", id) {
			t.Fatalf("missing layer template %s", id)
		}
		p := m.Execution
		if !slices.Contains(p.ImageOperations, "cutout") || !slices.Contains(p.ImageOperations, "layers") ||
			p.ImageField != "image_urls" || !p.UploadImages || p.Parameters["ratio"] != "size" {
			t.Fatalf("invalid APIMart image contract: %s", id)
		}
		admin := adminTemplate(m)
		if admin.Execution != nil || !slices.Equal(admin.ImageOperations, p.ImageOperations) {
			t.Fatalf("admin catalog must expose actions without the execution protocol: %s", id)
		}
		nano := id == "apimart:gemini-nano-banana-3"
		if p.OrderedLayers != nano || slices.Contains(p.ImageOperations, "expand") == nano {
			t.Fatalf("incorrect expansion or layer format: %s", id)
		}
	}
}

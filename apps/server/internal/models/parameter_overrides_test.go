package models

import (
	"testing"
)

func TestEffectiveModelOnlyNarrowsCapabilities(t *testing.T) {
	image, _ := template("apimart:seedream-4.5")
	base, e := EffectiveModel(image, map[string]ParameterOverride{})
	if e != nil || base.Revision != image.Revision {
		t.Fatal("empty override changed template")
	}
	narrowed, e := EffectiveModel(image, map[string]ParameterOverride{"resolution": {Allowed: []any{"4K"},
		Default: "4K"}})
	if e != nil || len(narrowed.Fields[0].Options) != 1 || narrowed.Fields[0].Default != "4K" || narrowed.Revision == image.Revision {
		t.Fatal("override not applied")
	}
	if len(image.Fields[0].Options) != 2 {
		t.Fatal("shared template mutated")
	}
	for _, o := range []map[string]ParameterOverride{
		{"resolution": {Allowed: []any{"8K"}, Default: "8K"}},
		{"resolution": {Allowed: []any{}}},
		{"resolution": {Allowed: []any{"4K"}}},
		{"resolution": {Allowed: []any{"4K", "4K"}, Default: "4K"}},
		{"unknown": {Default: true}},
	} {
		if _, e := EffectiveModel(image, o); e == nil {
			t.Fatal("invalid capability accepted")
		}
	}
	video, _ := template("apimart:seedance-1.5-pro")
	min, max := 6.0, 10.0
	if _, e := EffectiveModel(video, map[string]ParameterOverride{"duration": {Min: &min,
		Max: &max, Default: 8.0}}); e != nil {
		t.Fatal(e)
	}
	max = 16
	if _, e := EffectiveModel(video, map[string]ParameterOverride{"duration": {Max: &max}}); e == nil {
		t.Fatal("expanded duration accepted")
	}
	min = 4.5
	if _, e := EffectiveModel(video, map[string]ParameterOverride{"duration": {Min: &min}}); e == nil {
		t.Fatal("unaligned duration accepted")
	}
}

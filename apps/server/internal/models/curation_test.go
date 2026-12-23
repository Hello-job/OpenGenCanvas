package models

import (
	"testing"
)

func TestCuratedCatalogRespectsPerSeriesLimits(t *testing.T) {
	presets := historicalChatPresets(t)
	for kind, series := range curatedSelections() {
		limit := 2
		if kind == "chat" {
			limit = 1
		}
		seen := map[string]bool{}
		for name, ids := range series {
			if len(ids) == 0 || len(ids) > limit {
				t.Fatalf("%s/%s has %d choices", kind, name, len(ids))
			}
			for _, id := range ids {
				if seen[id] {
					t.Fatal("duplicate choice", id)
				}
				seen[id] = true
				if kind == "chat" {
					found := false
					for _, p := range presets {
						if p.ID == id {
							found = true
						}
					}
					if !found {
						t.Fatal("unknown chat preset", id)
					}
				} else {
					m, ok := template(id)
					if !ok || m.Kind != kind || !executable(m) {
						t.Fatal("unusable media template", id)
					}
				}
			}
		}
	}
	catalog := (&Directory{}).AdminCatalog()
	for _, m := range catalog {
		if m.Provider == "apimart" && !CuratedSelection(m.Kind, m.ID) {
			t.Fatal("old model offered by admin catalog", m.ID)
		}
		if len(m.ChatPresets) > 0 {
			t.Fatal("channel presets leaked into the shared model template", m.ID)
		}
	}
	// Narrowing the default catalog must not erase old definitions used by persisted task snapshots.
	if _, ok := template("apimart:seedance-1.5-pro"); !ok {
		t.Fatal("historical template was deleted")
	}
}

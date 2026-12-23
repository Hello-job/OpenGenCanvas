package skills

import "testing"

func TestOldCatalogIsRetired(t *testing.T) {
	for _, id := range []string{"ecommerce-image",
		"short-drama-screenwriter",
		"oac-16000000000081",
		"eachlabs-packaging-design-generation"} {
		if _, err := Resolve(id, ""); err != ErrNotFound {
			t.Errorf("retired ID %s remains selectable", id)
		}
	}
}

func TestWebCatalogExcludesClientWorkflows(t *testing.T) {
	removed := []string{"design-photoshop", "design-after-effects", "touchdesigner-workflow",
		"houdini-workflow", "blender-workflow", "control-in-app-browser", "dreamina-cli",
		"design-libtv", "skill-creator"}
	visible := map[string]Skill{}
	for _, skill := range Catalog() {
		visible[skill.ID] = skill
	}
	for _, name := range removed {
		id := "mm-" + name
		if _, ok := visible[id]; ok {
			t.Errorf("client workflow remains visible: %s", id)
		}
		for _, definition := range registry {
			if definition.ID == id {
				if _, err := Resolve(id, definition.Revision); err != ErrNotFound {
					t.Errorf("disabled workflow accepts new run: %s", id)
				}
			}
		}
	}
	for _, name := range []string{"blender-product-film", "deepwhite-blender-previs", "director-stage"} {
		skill, ok := visible["mm-"+name]
		if !ok {
			t.Fatalf("server/web workflow removed: %s", name)
		}
		if _, err := Resolve(skill.ID, skill.Revision); err != nil {
			t.Fatal(err)
		}
	}
}

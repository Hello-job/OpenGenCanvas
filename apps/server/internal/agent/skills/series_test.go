package skills

import (
	"bytes"
	"strings"
	"testing"
)

func TestCreativeSeriesFrozenGuides(t *testing.T) {
	defs := map[string]Definition{}
	for _, skill := range Catalog() {
		if defaults(skill).Category != "ip" && skill.ID != "packaging-workflow" {
			continue
		}
		d, err := Resolve(skill.ID, skill.Revision)
		if err != nil || d.CoverURL != "/skill-covers/"+skill.ID+".webp" {
			t.Fatalf("series entry %s: %v", skill.ID, err)
		}
		defs[skill.ID] = d
	}
	suite := defs["brand-ip-suite"]
	if len(defs) != 14 || suite.Category != "ip" || defs["packaging-workflow"].Category != "packaging" {
		t.Fatal("incomplete series catalog")
	}
	frozen, err := OpenPackage(suite.Archive)
	if err != nil {
		t.Fatal(err)
	}
	for id, d := range defs {
		if id == suite.ID || d.Category != "ip" {
			continue
		}
		path := "guides/" + id + "/SKILL.md"
		guide, err := frozen.Read(path)
		if err != nil || !strings.Contains(suite.Instructions, "("+path+")") {
			t.Fatalf("missing guide %s: %v", id, err)
		}
		own, err := OpenPackage(d.Archive)
		if err != nil {
			t.Fatal(err)
		}
		body, err := own.Read("SKILL.md")
		if err != nil || !bytes.Equal(body, guide) {
			t.Fatalf("standalone guide differs: %s", id)
		}
	}
	if _, err := frozen.Read("guides/sticker-pack/scripts/slice_grid.py"); err != nil {
		t.Fatal(err)
	}
	bundle := defs["packaging-workflow"]
	if len(bundle.Styles) != 0 {
		t.Fatal("packaging must infer its direction from the brief")
	}
	packaging, err := OpenPackage(bundle.Archive)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"references/packaging-types.md", "references/photo-to-package.md"} {
		if _, err := packaging.Read(name); err != nil {
			t.Fatal(err)
		}
	}
}

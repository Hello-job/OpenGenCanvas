package skills

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"testing"
)

func TestBrandSystemBuilderFrozenSources(t *testing.T) {
	var selected Skill
	for _, skill := range Catalog() {
		if skill.ID == "brand-system-builder" {
			selected = skill
			break
		}
	}
	definition, err := Resolve(selected.ID, selected.Revision)
	if err != nil {
		t.Fatal("brand workflow is not selectable", err)
	}
	if defaults(selected).Category != "packaging" {
		t.Fatal("brand workflow is missing its display category")
	}
	pkg, err := OpenPackage(definition.Archive)
	if err != nil {
		t.Fatal(err)
	}
	source, err := pkg.Read("SOURCE.json")
	if err != nil {
		t.Fatal("frozen attribution missing", err)
	}
	var manifest struct {
		Files map[string]struct{ SHA256 string }
	}
	if err := json.Unmarshal(source, &manifest); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"references/upstream/SKILL.md", "references/upstream/BENCHMARK.md", "LICENSE.txt"} {
		body, err := pkg.Read(path)
		if err != nil {
			t.Fatal("frozen upstream resource missing", path, err)
		}
		sum := sha256.Sum256(body)
		if hex.EncodeToString(sum[:]) != manifest.Files[path].SHA256 {
			t.Fatal("upstream resource differs from pinned source", path)
		}
	}
}

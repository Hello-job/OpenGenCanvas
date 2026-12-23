package skills

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"testing"
)

func TestPackagingProductVisualsFrozenSources(t *testing.T) {
	var selected Skill
	for _, skill := range Catalog() {
		if skill.ID == "packaging-product-visuals" {
			selected = skill
			break
		}
	}
	definition, err := Resolve(selected.ID, selected.Revision)
	if err != nil {
		t.Fatal("packaging workflow is not selectable", err)
	}
	if defaults(selected).Category != "packaging" {
		t.Fatal("packaging workflow is missing its display category")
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
		Revision string
		Files    map[string]struct{ SHA256 string }
	}
	if err := json.Unmarshal(source, &manifest); err != nil {
		t.Fatal(err)
	}
	if manifest.Revision != "cfded275a6f6b33c6c47b84eb90226acc07c1ee6" || len(manifest.Files) != 14 {
		t.Fatal("pinned installable package or license is incomplete")
	}
	for path, record := range manifest.Files {
		body, err := pkg.Read(path)
		if err != nil {
			t.Fatal("frozen upstream resource missing", path, err)
		}
		sum := sha256.Sum256(body)
		if hex.EncodeToString(sum[:]) != record.SHA256 {
			t.Fatal("upstream resource differs from pinned source", path)
		}
	}
}

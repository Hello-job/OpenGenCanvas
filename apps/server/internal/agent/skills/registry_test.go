package skills

import (
	"bytes"
	"compress/gzip"
	"testing"
)

func TestReviewedCatalogResolution(t *testing.T) {
	catalog := Catalog()
	if len(catalog) != 182 {
		t.Fatalf("got %d skills", len(catalog))
	}
	for _, skill := range catalog {
		definition, err := Resolve(skill.ID, skill.Revision)
		if err != nil || definition.Instructions == "" {
			t.Fatalf("skill %s: %v", skill.ID, err)
		}
		if _, err := Resolve(skill.ID, "previous-revision"); err == nil {
			t.Fatal("stale instructions accepted")
		}
	}
	// Mutating a returned catalog cannot alter server instructions or routing.
	catalog[0].ID = "changed"
	if Catalog()[0].ID == "changed" {
		t.Fatal("catalog aliases registry")
	}
	for _, id := range []string{"../../secret", "unknown", ""} {
		if _, err := Resolve(id, ""); err == nil {
			t.Fatal("unregistered path accepted")
		}
	}
}

func TestImportedPackageArchive(t *testing.T) {
	var revision string
	for _, skill := range Catalog() {
		if skill.ID == "mm-video-recreation" {
			revision = skill.Revision
			break
		}
	}
	if revision == "" {
		t.Fatal("imported short-drama package missing")
	}
	definition, err := Resolve("mm-video-recreation", revision)
	if err != nil || len(definition.Archive) == 0 {
		t.Fatal("package archive missing", err)
	}
	files, err := DecodeArchive(definition.Archive)
	if err != nil || files["REVIEW.md"] == "" {
		t.Fatal("package card missing", err)
	}
	definition.Archive[0] ^= 0xff
	fresh, _ := Resolve("mm-video-recreation", revision)
	if _, err := DecodeArchive(fresh.Archive); err != nil {
		t.Fatal("resolved archive aliases registry", err)
	}
}

func TestDecodeArchiveRejectsInvalidContent(t *testing.T) {
	var compressed bytes.Buffer
	writer := gzip.NewWriter(&compressed)
	_, _ = writer.Write([]byte(`{"../secret":"value"}`))
	_ = writer.Close()
	if _, err := DecodeArchive(compressed.Bytes()); err == nil {
		t.Fatal("archive traversal accepted")
	}
	if _, err := DecodeArchive([]byte("not-gzip")); err == nil {
		t.Fatal("corrupt archive accepted")
	}
}

package skills

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"testing"
)

func TestDomesticResourceIntegrity(t *testing.T) {
	data, err := os.ReadFile("provenance.json")
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		Skills []struct {
			ID         string
			SourceName string
			Files      []struct {
				Path   string
				SHA256 string
				Bytes  int
			}
		}
	}
	if err = json.Unmarshal(data, &manifest); err != nil {
		t.Fatal(err)
	}
	byID := map[string]Definition{}
	for _, definition := range registry {
		byID[definition.ID] = definition
	}
	count := 0
	for _, source := range manifest.Skills {
		definition, ok := byID[source.ID]
		if !ok {
			t.Fatal("original package missing", source.ID)
		}
		p, err := OpenPackage(definition.Archive)
		if err != nil {
			t.Fatal(err)
		}
		if len(p.List()) != len(source.Files) {
			t.Fatal(source.ID, "resource count changed")
		}
		for _, file := range source.Files {
			body, err := p.Read(webResourcePath(file.Path))
			if err != nil {
				t.Fatal(source.ID, file.Path, err)
			}
			name := source.SourceName + "/" + file.Path
			original, err := files.ReadFile(name)
			if err != nil {
				t.Fatal(source.ID, file.Path, err)
			}
			if !bytes.Equal(body, webResource(name, original)) {
				t.Fatal(source.ID, file.Path, "unexpected web package content")
			}
			sum := sha256.Sum256(original)
			if len(original) != file.Bytes || hex.EncodeToString(sum[:]) != file.SHA256 {
				t.Fatal(source.ID, file.Path, "original bytes changed")
			}
			count++
		}
	}
	if len(manifest.Skills) != 175 || count != 2833 {
		t.Fatal("incomplete domestic migration", count)
	}
}
func TestZIPRejectsTraversalDuplicateAndSymlink(t *testing.T) {
	for _, mode := range []string{"../secret", "duplicate", "symlink"} {
		var out bytes.Buffer
		z := zip.NewWriter(&out)
		if mode == "duplicate" {
			for i := 0; i < 2; i++ {
				w, _ := z.Create("same.txt")
				_, _ = w.Write([]byte("a"))
			}
		} else {
			h := &zip.FileHeader{Name: mode}
			if mode == "symlink" {
				h.SetMode(os.ModeSymlink | 0777)
			}
			w, _ := z.CreateHeader(h)
			_, _ = w.Write([]byte("x"))
		}
		_ = z.Close()
		if _, err := OpenPackage(out.Bytes()); err == nil {
			t.Fatal("accepted", mode)
		}
	}
}

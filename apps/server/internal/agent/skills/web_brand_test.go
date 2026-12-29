package skills

import (
	"bytes"
	"encoding/json"
	"regexp"
	"strings"
	"testing"
)

func TestOpenGenCanvasSkillIdentity(t *testing.T) {
	foreignHost := regexp.MustCompile("(?i)mini?max|lovart|freepik|magnific\\b|libtv|dreamina|即梦")
	for _, skill := range Catalog() {
		d, err := Resolve(skill.ID, skill.Revision)
		if err != nil {
			t.Fatal(skill.ID, err)
		}
		for _, text := range []string{skill.Name, skill.Description, skill.Placeholder, d.Instructions} {
			if match := foreignHost.FindString(text); match != "" {
				t.Errorf("%s contains host %q", skill.ID, match)
			}
		}
		if !strings.Contains(d.Instructions, "OpenGenCanvas Agent") {
			t.Errorf("%s missing OpenGenCanvas Agent identity", skill.ID)
		}
		pkg, err := OpenPackage(d.Archive)
		if err != nil {
			t.Fatal(skill.ID, err)
		}
		entry, err := pkg.Read("SKILL.md")
		if err != nil || foreignHost.Match(entry) {
			t.Errorf("%s frozen entry contains host %q or is unreadable: %v", skill.ID, foreignHost.Find(entry), err)
		}
		if skill.ID == "brand-system-builder" {
			for _, name := range []string{
				"references/opengencanvas/SKILL.md", "references/opengencanvas/BENCHMARK.md",
			} {
				guide, err := pkg.Read(name)
				if err != nil ||
					!bytes.Contains(entry, []byte(name)) ||
					foreignHost.Match(guide) || !bytes.Contains(guide, []byte("OpenGenCanvas")) {
					t.Errorf("invalid OpenGenCanvas reference %s: %v", name, err)
				}
			}
		}
		if !strings.Contains(d.Instructions, "用户已选模型和锁定参数优先") ||
			!strings.Contains(d.Instructions, "list_available_models") {
			t.Errorf("%s missing media selection instructions", skill.ID)
		}
		if skill.ID == "mm-reference-video-recreation-workflow" && !bytes.Contains(entry, []byte(skillModelRule)) {
			t.Error("video model policy missing")
		}
	}
}

func TestOpenGenCanvasMotionDefaults(t *testing.T) {
	const id = "mm-brand-kinetic-typography-promo"
	for _, skill := range Catalog() {
		if skill.ID != id {
			continue
		}
		d, err := Resolve(id, skill.Revision)
		if err != nil {
			t.Fatal(err)
		}
		pkg, err := OpenPackage(d.Archive)
		if err != nil {
			t.Fatal(err)
		}
		for _, path := range []string{"references/example-ideaform.json", "references/example-reelcraft.json",
			"scripts/mgfx_ideaform.py"} {
			data, err := pkg.Read(path)
			if err != nil ||
				!bytes.Contains(data, []byte("OpenGenCanvas")) ||
				bytes.Contains(bytes.ToLower(data), []byte("minimax")) {
				t.Errorf("unexpected branding in %s: %v", path, err)
			}
			if strings.HasSuffix(path, ".json") && !json.Valid(data) {
				t.Errorf("invalid template %s", path)
			}
		}
		meta, err := pkg.Read("meta.yaml")
		if err != nil || !bytes.Contains(meta, []byte("author-en: MiniMax Design")) {
			t.Error("upstream credit missing")
		}
		return
	}
	t.Fatal("motion typography skill missing")
}

func TestSkillModelPreferences(t *testing.T) {
	forbidden := regexp.MustCompile(`(?i)mini?max[ _-]*(h3|music|speech|/music)|SD 2\.0|` +
		`model selection is mandatory|(?:video model|H3) .{0,5}recommended default\b`)
	for _, d := range registry {
		if d.disabled {
			continue
		}
		pkg, err := OpenPackage(d.Archive)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range pkg.List() {
			if !strings.HasSuffix(r.Path, ".md") && !strings.HasSuffix(r.Path, "meta.yaml") {
				continue
			}
			b, err := pkg.Read(r.Path)
			if err != nil {
				t.Fatal(err)
			}
			if hit := forbidden.Find(b); len(hit) > 0 {
				t.Errorf("%s/%s has a fixed model instruction: %s", d.ID, r.Path, hit)
			}
			if strings.Contains(string(b), "references/video-multi-ref.md") {
				if _, err := pkg.Read("references/video-multi-ref.md"); err != nil {
					t.Fatal("broken video reference", err)
				}
			}
		}
	}
}

func TestSkillModelAdaptationPreservesUnrelatedText(t *testing.T) {
	for _, tc := range []struct{ path, text string }{
		{"test/SKILL.md", "Use H1/H2/H3 for headings.\nGrid minmax(0, 1fr)"},
		{"test/meta.yaml", "author-en: MiniMax Design"},
		{"test/scripts/render.py", "h3Prompt = 'MiniMax H3'"},
	} {
		if got := string(webResource(tc.path, []byte(tc.text))); got != tc.text {
			t.Errorf("%s became %q", tc.path, got)
		}
	}
}

package agent

import (
	"testing"

	"opengencanvas.local/server/internal/agent/skills"
)

func importedSkillSnapshot(t *testing.T) snapshot {
	t.Helper()
	for _, skill := range skills.Catalog() {
		if skill.ID != "mm-video-recreation" {
			continue
		}
		definition, err := skills.Resolve(skill.ID, skill.Revision)
		if err != nil {
			t.Fatal(err)
		}
		return snapshot{SkillID: skill.ID, SkillArchive: definition.Archive}
	}
	t.Fatal("imported skill missing")
	return snapshot{}
}

func TestReadSkillFileListsAndReadsFrozenPackage(t *testing.T) {
	snap := importedSkillSnapshot(t)
	listed, code := readSkillFile(snap, "")
	if code != "" {
		t.Fatal(code)
	}
	files := listed.(map[string]any)["files"].([]map[string]any)
	if len(files) < 3 {
		t.Fatalf("got %d package files", len(files))
	}
	for index := 1; index < len(files); index++ {
		if files[index-1]["path"].(string) >= files[index]["path"].(string) {
			t.Fatal("package paths not sorted")
		}
	}
	read, code := readSkillFile(snap, "REVIEW.md")
	if code != "" || read.(map[string]any)["content"] == "" {
		t.Fatal("package file unreadable", code)
	}
}

func TestReadSkillFileRejectsUnknownOrUnsafePath(t *testing.T) {
	snap := importedSkillSnapshot(t)
	for requested, want := range map[string]string{
		"../secret":  "invalid_skill_file",
		"/secret":    "invalid_skill_file",
		"cards\\x":   "invalid_skill_file",
		"missing.md": "skill_file_not_found",
	} {
		if _, code := readSkillFile(snap, requested); code != want {
			t.Fatalf("%q got %q want %q", requested, code, want)
		}
	}
	if _, code := readSkillFile(snapshot{SkillID: "broken", SkillArchive: []byte("invalid")}, ""); code != "skill_package_unavailable" {
		t.Fatal("corrupt package accepted")
	}
}

func TestLargeSkillPaginationAndBinaryResources(t *testing.T) {
	for _, skill := range skills.Catalog() {
		if skill.ID != "mm-typography-product-tvc" && skill.ID != "mm-multilingual-hand-drawn-story-video" {
			continue
		}
		definition, err := skills.Resolve(skill.ID, skill.Revision)
		if err != nil {
			t.Fatal(err)
		}
		snap := snapshot{SkillID: skill.ID, SkillArchive: definition.Archive}
		p, err := skills.OpenPackage(definition.Archive)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := p.Read("SKILL.md")
		content := ""
		offset := 0
		for {
			value, code := readSkillPage(snap, skillFileInput{Path: "SKILL.md", Offset: offset, Limit: 1001})
			if code != "" {
				t.Fatal(code)
			}
			page := value.(map[string]any)
			content += page["content"].(string)
			if page["complete"].(bool) {
				break
			}
			offset = page["nextOffset"].(int)
		}
		if content != string(body) {
			t.Fatal("pagination changed Unicode content")
		}
		for _, file := range p.List() {
			if !file.Text {
				value, code := readSkillPage(snap, skillFileInput{Path: file.Path})
				if code != "" || value.(map[string]any)["binary"] != true || value.(map[string]any)["content"] != nil {
					t.Fatal("binary leaked to context")
				}
				break
			}
		}
	}
}

func TestReadSkillFileAfterSkillSwitch(t *testing.T) {
	snapshots := map[string]snapshot{}
	for _, skill := range skills.Catalog() {
		if skill.ID != "mm-original-character-sheet" && skill.ID != "mm-miyazaki-inspired-animation" {
			continue
		}
		def, err := skills.Resolve(skill.ID, skill.Revision)
		if err != nil {
			t.Fatal(err)
		}
		snapshots[skill.ID] = snapshot{SkillID: skill.ID, SkillArchive: def.Archive}
	}
	path := "references/turnaround-fidelity.md"
	if _, code := readSkillFile(snapshots["mm-original-character-sheet"], path); code != "" {
		t.Fatal(code)
	}
	current := snapshots["mm-miyazaki-inspired-animation"]
	value, code := readSkillFile(current, path)
	if code != "skill_file_not_found" {
		t.Fatal("historical path must not read another skill", code)
	}
	details := value.(map[string]any)
	if details["skillId"] != current.SkillID || details["path"] != path || details["content"] != nil {
		t.Fatal("missing-file result must identify the current frozen package without leaking other packages")
	}
	files := details["availableFiles"].([]string)
	if len(files) != 2 || files[0] != "SKILL.md" || details["recoveryHint"] == "" {
		t.Fatal("missing-file result must give current paths and a recovery hint")
	}
}

func TestSkillFileToolRequiresSelectedSkill(t *testing.T) {
	for _, run := range []Run{{}, {SkillID: "mm-original-character-sheet"}} {
		found := false
		for _, tool := range toolDefinitions(run) {
			if tool.Name == "read_skill_file" {
				found = true
			}
		}
		if found != (run.SkillID != "") {
			t.Fatal("skill read capability does not match selected skill")
		}
	}
	if _, code := readSkillFile(snapshot{}, "SKILL.md"); code != "skill_not_selected" {
		t.Fatal(code)
	}
}

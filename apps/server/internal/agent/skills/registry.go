// Package skills contains the reviewed, server-owned creative instructions.
// No request can supply a filesystem path, tool grants or an executable script.
package skills

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"strings"
)

//go:embed catalog.json common.md compatibility.md web-adaptations.json all:*/*
var files embed.FS

type Skill struct {
	Styles      []Style `json:"styles,omitempty"`
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Description string  `json:"description"`
	Placeholder string  `json:"placeholder"`
	Output      string  `json:"output"`
	Revision    string  `json:"revision"`
}

type Definition struct {
	Skill
	Instructions string
	Archive      []byte
	Category     string
	CoverURL     string
	disabled     bool
}

// Source directories are local metadata, separate from stable public skill IDs.
type catalogEntry struct {
	Skill
	Directory string   `json:"directory"`
	Category  string   `json:"category"`
	CoverURL  string   `json:"coverUrl,omitempty"`
	Guides    []string `json:"guides,omitempty"`
	Disabled  bool     `json:"disabled,omitempty"`
}

var (
	ErrNotFound = errors.New("creative_skill_not_found")
	ErrChanged  = errors.New("creative_skill_changed")
	registry    = load()
)

func load() []Definition {
	data, e := files.ReadFile("catalog.json")
	if e != nil {
		panic(e)
	}
	var catalog []catalogEntry
	if e := json.Unmarshal(data, &catalog); e != nil {
		panic(e)
	}
	common, e := files.ReadFile("common.md")
	if e != nil {
		panic(e)
	}
	compatibility, e := files.ReadFile("compatibility.md")
	if e != nil {
		panic(e)
	}
	adaptations := loadWebAdaptations()
	result := make([]Definition, 0, len(catalog))
	seen := map[string]bool{}
	seenDirectories := map[string]bool{}
	for _, entry := range catalog {
		skill := entry.Skill
		if skill.ID == "" || seen[skill.ID] || strings.ContainsAny(skill.ID, "/.\\") || skill.Output != "text-draft" {
			panic("invalid creative skill catalog")
		}
		if !fs.ValidPath(entry.Directory) ||
			entry.Directory == "." ||
			strings.ContainsAny(entry.Directory,
				"/\\") ||
			seenDirectories[entry.Directory] {
			panic("invalid creative skill directory: " + skill.ID)
		}
		seen[skill.ID] = true
		seenDirectories[entry.Directory] = true
		data, e := files.ReadFile(entry.Directory + "/SKILL.md")
		if e != nil {
			panic(e)
		}
		data = webResource(entry.Directory+"/SKILL.md", data)
		normalized := strings.TrimPrefix(strings.ReplaceAll(string(data), "\r\n", "\n"), "\ufeff")
		parts := strings.SplitN(normalized, "---\n", 3)
		if len(parts) != 3 || parts[0] != "" || !strings.Contains(parts[1], "name:") {
			panic("invalid creative skill header: " + skill.ID)
		}
		archive, e := loadPackage(entry.Directory, entry.Guides)
		if e != nil {
			panic(e)
		}
		instructions := string(common) + "\n# " + skill.Name + "\n" + strings.TrimSpace(parts[2]) +
			"\n" + string(compatibility)
		if len(data) > 16<<10 {
			instructions = string(common) + "\n# " + skill.Name + "\n" + skill.Description +
				"\nThe complete instructions are frozen in SKILL.md. Before planning or executing, " +
				"read SKILL.md with read_skill_file, following nextOffset until complete. " +
				"Read referenced files only when needed.\n" + string(compatibility)
		}
		if note := adaptations[skill.ID]; note != "" {
			instructions += "\n# 本技能网页执行约束\n" + note + "\n"
		}
		digest := sha256.Sum256(append(append([]byte(instructions), 0), archive...))
		skill.Revision = "sha256:" + hex.EncodeToString(digest[:])
		skill.Styles = mustLoadStyles(skill, archive)
		result = append(result,
			Definition{Skill: skill,
				Instructions: instructions,
				Archive:      archive,
				Category:     entry.Category,
				CoverURL:     entry.CoverURL,
				disabled:     entry.Disabled})
	}
	for id := range adaptations {
		if !seen[id] {
			panic("unknown web adaptation: " + id)
		}
	}
	return result
}

func Catalog() []Skill {
	result := make([]Skill, 0, len(registry))
	for _, definition := range registry {
		if definition.disabled {
			continue
		}
		result = append(result, definition.Skill)
	}
	return result
}

func Resolve(id, revision string) (Definition, error) {
	for _, definition := range registry {
		if definition.ID == id && !definition.disabled {
			if definition.Revision != revision {
				return Definition{}, ErrChanged
			}
			definition.Archive = append([]byte(nil), definition.Archive...)
			return definition, nil
		}
	}
	return Definition{}, ErrNotFound
}

func loadWebAdaptations() map[string]string {
	data, err := files.ReadFile("web-adaptations.json")
	if err != nil {
		panic(err)
	}
	var result map[string]string
	if err := json.Unmarshal(data, &result); err != nil {
		panic(err)
	}
	return result
}

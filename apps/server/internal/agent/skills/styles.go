package skills

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"net/url"
)

type StyleImage struct {
	ID   string `json:"id"`
	URL  string `json:"url"`
	Role string `json:"role"`
	Path string `json:"-"`
	Data []byte `json:"-"`
}

type Style struct {
	ID                string       `json:"id"`
	Name              string       `json:"name"`
	CoverURL          string       `json:"coverUrl"`
	ReferenceImageIDs []string     `json:"referenceImageIds"`
	Images            []StyleImage `json:"images"`
	Rules             string       `json:"-"`
}

type styleManifest struct {
	ID                string   `json:"id"`
	Name              string   `json:"name"`
	RulesPath         string   `json:"rulesPath"`
	ReferenceImageIDs []string `json:"referenceImageIds"`
	Images            []struct {
		ID     string `json:"id"`
		Path   string `json:"path"`
		Role   string `json:"role"`
		SHA256 string `json:"sha256"`
	} `json:"images"`
}

func loadStyles(skill Skill, archive []byte) ([]Style, error) {
	p, err := OpenPackage(archive)
	if err != nil {
		return nil, err
	}
	body, err := p.Read("styles.json")
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var manifests []styleManifest
	if json.Unmarshal(body, &manifests) != nil || len(manifests) > 20 {
		return nil, ErrArchive
	}
	result := []Style{}
	seen := map[string]bool{}
	for _, m := range manifests {
		if !ValidResourcePath(m.ID) || seen[m.ID] || m.Name == "" ||
			len(m.Images) == 0 || len(m.ReferenceImageIDs) != 2 {
			return nil, ErrArchive
		}
		seen[m.ID] = true
		style, err := loadStyle(skill, p, m)
		if err != nil {
			return nil, err
		}
		result = append(result, style)
	}
	return result, nil
}

func loadStyle(skill Skill, p *Package, m styleManifest) (Style, error) {
	rules, err := p.Read(m.RulesPath)
	if err != nil || len(rules) == 0 || len(rules) > 12000 {
		return Style{}, ErrArchive
	}
	s := Style{ID: m.ID, Name: m.Name, Rules: string(rules),
		ReferenceImageIDs: m.ReferenceImageIDs, Images: []StyleImage{}}
	seen := map[string]bool{}
	for _, image := range m.Images {
		if seen[image.ID] || image.ID == "" {
			return Style{}, ErrArchive
		}
		seen[image.ID] = true
		body, err := p.Read(image.Path)
		digest := sha256.Sum256(body)
		if err != nil || len(body) == 0 || hex.EncodeToString(digest[:]) != image.SHA256 {
			return Style{}, ErrArchive
		}
		imageURL := "/api/v1/agent/skills/" + url.PathEscape(skill.ID) + "/styles/" + url.PathEscape(m.ID) +
			"/images/" + url.PathEscape(image.ID) + "?revision=" + url.QueryEscape(skill.Revision)
		s.Images = append(s.Images, StyleImage{
			ID: image.ID, URL: imageURL, Role: image.Role, Path: image.Path, Data: body,
		})
	}
	if m.ReferenceImageIDs[0] == m.ReferenceImageIDs[1] {
		return Style{}, ErrArchive
	}
	for _, id := range m.ReferenceImageIDs {
		if !seen[id] {
			return Style{}, ErrArchive
		}
	}
	s.CoverURL = s.Images[0].URL
	return s, nil
}

// ResolveArchivedStyle uses the package frozen when the question's run began.
func ResolveArchivedStyle(skill Skill, archive []byte, id string) (Style, error) {
	styles, err := loadStyles(skill, archive)
	if err != nil {
		return Style{}, err
	}
	skill.Styles = styles
	return (Definition{Skill: skill}).ResolveStyle(id)
}

func (d Definition) ResolveStyle(id string) (Style, error) {
	for _, style := range d.Styles {
		if style.ID == id {
			return style, nil
		}
	}
	return Style{}, ErrNotFound
}

func StyleImageContent(skillID, revision, styleID, imageID string) ([]byte, error) {
	d, err := Resolve(skillID, revision)
	if err != nil {
		return nil, err
	}
	s, err := d.ResolveStyle(styleID)
	if err != nil {
		return nil, err
	}
	for _, image := range s.Images {
		if image.ID == imageID {
			return append([]byte(nil), image.Data...), nil
		}
	}
	return nil, ErrNotFound
}

func mustLoadStyles(skill Skill, archive []byte) []Style {
	styles, err := loadStyles(skill, archive)
	if err != nil {
		panic(err)
	}
	return styles
}

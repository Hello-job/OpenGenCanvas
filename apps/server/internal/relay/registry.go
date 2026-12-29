// Package relay coordinates opt-in channel setup and storefront publication.
// A plugin is data only. Neither the browser nor a plugin supplies executable code.
package relay

import (
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"io"
	"io/fs"
	"os"
	"regexp"
	"strings"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

//go:embed plugins/*.json
var bundled embed.FS

var pluginID = regexp.MustCompile("^[a-z][a-z0-9-]{1,47}$")

type manifest struct {
	CuratedMedia bool                 `json:"curatedMedia,omitempty"`
	Version      int                  `json:"version"`
	ID           string               `json:"id"`
	Name         string               `json:"name"`
	BaseURL      string               `json:"baseUrl"`
	Provider     string               `json:"provider"`
	Models       []models.RelayPreset `json:"models"`
}

type Plugin struct {
	Recommended bool    `json:"recommended,omitempty"`
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	BaseURL     string  `json:"baseUrl"`
	Builtin     bool    `json:"builtin"`
	LogoPNG     []byte  `json:"logoPng,omitempty"`
	Revision    string  `json:"revision"`
	Models      []Model `json:"models"`
	provider    string
}

type Model struct {
	DirectoryIDs []string `json:"directoryIds,omitempty"`
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Kind         string   `json:"kind"`
	preset       models.RelayPreset
}

type Registry []Plugin

func (p Plugin) builtinAPIMart() bool {
	return p.Builtin && p.ID == "apimart" && p.provider == "apimart" &&
		models.UsesAPIMartBilling(p.provider, p.BaseURL)
}

// Load takes an immutable snapshot at startup. Local plugins cannot shadow a
// bundled ID, name or endpoint. Never include the contents in diagnostics.
func Load(dir string) (Registry, error) {
	root, err := fs.Sub(bundled, "plugins")
	if err != nil {
		return nil, err
	}
	var plugins Registry
	if err = plugins.read(root, true); err != nil {
		return nil, err
	}
	if dir != "" {
		// A malformed local file must not take down the API or other relays.
		err = plugins.read(os.DirFS(dir), false)
	}
	return plugins, err
}

func (r *Registry) read(root fs.FS, builtin bool) error {
	entries, err := fs.ReadDir(root, ".")
	if err != nil {
		return err
	}
	var failures []error
	for _, entry := range entries {
		if !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		if err := r.add(root, entry, builtin); err != nil {
			failures = append(failures, fmt.Errorf("relay plugin %q: %w", entry.Name(), err))
		}
	}
	return errors.Join(failures...)
}

func (r *Registry) add(root fs.FS, entry fs.DirEntry, builtin bool) error {
	if !entry.Type().IsRegular() {
		return errors.New("expected regular file")
	}
	f, err := root.Open(entry.Name())
	if err != nil {
		return err
	}
	defer f.Close()
	const limit = 128 << 10
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || len(data) > limit {
		return errors.New("cannot read file (max 128 KiB)")
	}
	plugin, err := parse(data, builtin)
	if err != nil {
		return err
	}
	for _, p := range *r {
		if p.ID == plugin.ID || strings.EqualFold(p.Name, plugin.Name) || p.BaseURL == plugin.BaseURL {
			return errors.New("duplicate ID, name or endpoint")
		}
	}
	if !builtin {
		plugin.LogoPNG = localLogo(root, strings.TrimSuffix(entry.Name(), ".json")+".png")
	}
	*r = append(*r, plugin)
	return nil
}

// Optional artwork must not break a valid plugin or make the browser contact
// the relay. Only publish pixels, never arbitrary file contents or metadata.
func localLogo(root fs.FS, name string) []byte {
	const limit = 64 << 10
	info, err := fs.Lstat(root, name)
	if err != nil || !info.Mode().IsRegular() || info.Size() > limit {
		return nil
	}
	f, err := root.Open(name)
	if err != nil {
		return nil
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || len(raw) > limit {
		return nil
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width > 512 || cfg.Height > 512 {
		return nil
	}
	img, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil
	}
	var out bytes.Buffer
	if png.Encode(&out, img) != nil || out.Len() > limit {
		return nil
	}
	return out.Bytes()
}

func parse(data []byte, builtin bool) (Plugin, error) {
	var m manifest
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if d.Decode(&m) != nil || d.Decode(new(any)) != io.EOF || m.Version != 1 || !pluginID.MatchString(m.ID) ||
		!models.ValidName(m.Name) || m.Name != strings.TrimSpace(m.Name) || len(m.Models) < 1 || len(m.Models) > 50 {
		return Plugin{}, models.ErrInvalid
	}
	if _, err := outbound.ValidateURL(m.BaseURL); err != nil {
		return Plugin{}, models.ErrInvalid
	}
	p := Plugin{ID: m.ID, Name: m.Name, BaseURL: m.BaseURL, provider: m.Provider, Builtin: builtin}
	p.Recommended = p.builtinAPIMart()
	if m.CuratedMedia {
		if !p.builtinAPIMart() {
			return Plugin{}, models.ErrInvalid
		}
		m.addCuratedMedia()
	}
	seen := map[string]bool{}
	var revisions []string
	for i, preset := range m.Models {
		t, err := models.ResolveRelayPreset(m.Provider, m.BaseURL, preset)
		model := Model{ID: t.UpstreamModel, Name: t.Name, Kind: t.Kind, preset: preset}
		if m.CuratedMedia && t.UpstreamModel == "suno" && (t.ID == "apimart:suno-v6" || t.ID == "apimart:suno-sounds") {
			// Music and effects share one directory entry but have separate submission paths.
			model.ID = t.ID
			model.DirectoryIDs = []string{"suno", "ai-music"}
		}
		if err != nil || seen[model.ID] {
			return Plugin{}, fmt.Errorf("invalid or duplicate model at index %d", i)
		}
		seen[model.ID] = true
		p.Models = append(p.Models, model)
		revisions = append(revisions, t.Revision)
	}
	if m.CuratedMedia {
		p.Revision = models.Fingerprint([]any{m, p.Models, revisions})
	} else {
		p.Revision = models.Fingerprint(m)
	}
	return p, nil
}

func (m *manifest) addCuratedMedia() {
	for _, t := range models.Catalog() {
		if t.Provider == m.Provider && t.Kind != "chat" && models.CuratedSelection(t.Kind, t.ID) {
			m.Models = append(m.Models, models.RelayPreset{TemplateID: t.ID})
		}
	}
}

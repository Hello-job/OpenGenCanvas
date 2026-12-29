package relay

import (
	"bytes"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestLocalRelayLogo(t *testing.T) {
	dir := t.TempDir()
	raw, err := os.ReadFile("../../../../docs/examples/relay-plugin.json")
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "local.json"), raw, 0600); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "local.png")
	check := func(want bool) {
		t.Helper()
		plugins, err := Load(dir)
		if err != nil {
			t.Fatal(err)
		}
		p := plugins[len(plugins)-1]
		if p.Builtin || (len(p.LogoPNG) > 0) != want || bytes.Contains(p.LogoPNG, []byte("trailer")) {
			t.Fatal("unexpected community logo")
		}
	}
	check(false)
	for _, size := range []int{64, 513} {
		var buf bytes.Buffer
		if err = png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, size, size))); err != nil {
			t.Fatal(err)
		}
		buf.WriteString("trailer")
		if err = os.WriteFile(path, buf.Bytes(), 0600); err != nil {
			t.Fatal(err)
		}
		check(size == 64)
		if size == 64 {
			target := filepath.Join(dir, "other.png")
			if err = os.Rename(path, target); err != nil {
				t.Fatal(err)
			}
			if err = os.Symlink(target, path); err != nil {
				t.Fatal(err)
			}
			check(false)
			if err = os.Remove(path); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err = os.WriteFile(path, []byte("<svg/>"), 0600); err != nil {
		t.Fatal(err)
	}
	check(false)
}

func TestRelayPlugins(t *testing.T) {
	plugins, err := Load("")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{"apimart": true, "openrouter": true, "siliconflow": true, "dmxapi": true}
	for _, p := range plugins {
		if len(p.Models) == 0 || !p.Builtin || p.Recommended != (p.ID == "apimart") {
			t.Fatal(p.ID)
		}
		delete(want, p.ID)
	}
	if len(want) > 0 {
		t.Fatal(want)
	}
}

func TestAPIMartCuratedBindings(t *testing.T) {
	raw, err := bundled.ReadFile("plugins/apimart.json")
	if err != nil {
		t.Fatal(err)
	}
	p, err := parse(raw, true)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = parse(raw, false); err == nil {
		t.Fatal("local manifest must not opt into the trusted catalog")
	}
	again, err := parse(raw, true)
	if err != nil || p.Revision != again.Revision {
		t.Fatal("unstable catalog snapshot")
	}
	media := map[string]bool{}
	for _, t := range (&models.Directory{}).AdminCatalog() {
		if t.Provider == "apimart" && t.CanGenerate {
			media[t.ID] = true
		}
	}
	for _, m := range p.Models {
		if m.Kind == "chat" {
			continue
		}
		if !media[m.preset.TemplateID] {
			t.Fatal("unexpected template", m.ID)
		}
		delete(media, m.preset.TemplateID)
	}
	if len(media) != 0 {
		t.Fatal("missing templates", media)
	}
	partial := map[string]bool{"suno": true, "ai-music": true, "kling-v3": true, "seedream-5-0-pro": true,
		"MiniMax-H3-Max": true, "gpt-4o": true, "KLING-V4": true, "seedance-1-5-pro": true}
	result, presets := p.match(partial)
	if len(presets) != 6 || len(result.Skipped) != len(p.Models)-6 || result.Unsupported != 2 {
		t.Fatal(result)
	}
	for _, id := range []string{
		"gpt-4o", "kling-v3", "seedream-5-0-pro", "MiniMax-H3-Max", "apimart:suno-v6", "apimart:suno-sounds",
	} {
		if !slices.Contains(result.Installed, id) {
			t.Fatal("missing binding", id)
		}
	}
}

func TestRelayTemplate(t *testing.T) {
	raw, err := os.ReadFile("../../../../docs/examples/relay-plugin.json")
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	file := filepath.Join(dir, "community.json")
	if err = os.WriteFile(file, raw, 0600); err != nil {
		t.Fatal(err)
	}
	plugins, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	p := plugins[len(plugins)-1]
	if p.Builtin || len(p.Models) != 2 || p.Models[0].Kind != "chat" || p.Models[1].Kind != "image" {
		t.Fatal(p.ID)
	}
	for _, bad := range []string{
		strings.Replace(string(raw), "example-relay", "apimart", 1),
		strings.Replace(string(raw), "https://relay.example.com", "http://localhost", 1),
		strings.Replace(string(raw), "relay.example.com", "127.0.0.1", 1),
		strings.Replace(string(raw), "example-image", "example-chat", 1),
		strings.Replace(string(raw), `"version": 1`, `"version": 2`, 1),
		strings.Replace(string(raw), `"version": 1`, `"apiKey":"private-fixture","version":1`, 1),
		strings.Replace(string(raw), "/images/generations", "https://other.example/path", 1),
		string(raw) + "{}",
	} {
		if err = os.WriteFile(file, []byte(bad), 0600); err != nil {
			t.Fatal(err)
		}
		loaded, err := Load(dir)
		if err == nil || strings.Contains(err.Error(), "private-fixture") || len(loaded) != len(plugins)-1 {
			t.Fatal("invalid plugin accepted or exposed")
		}
	}
}

func TestRelayLocalPlugins(t *testing.T) {
	dir := os.Getenv("OPENGENCANVAS_RELAY_PLUGIN_DIR")
	if dir == "" {
		t.Skip("no local plugin directory configured")
	}
	plugins, err := Load(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range plugins {
		if !p.Builtin {
			t.Logf("loaded %s with %d model bindings", p.ID, len(p.Models))
		}
	}
}

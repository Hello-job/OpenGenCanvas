package models

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"reflect"
	"strings"
)

type UpstreamVariant struct {
	When          map[string]any `json:"when"`
	UpstreamModel string         `json:"upstreamModel"`
}

type UpstreamVariants []UpstreamVariant

// Freeze a mapping change into both the channel revision and the logical publication.
func (row Published) definition() (Template, bool) {
	t, ok := row.baseDefinition()
	if ok && len(row.UpstreamVariants) > 0 {
		// Older bindings can carry a mapping the fixed adapter would silently ignore.
		if t.AvatarMode != "" {
			return Template{}, false
		}
		raw, err := json.Marshal(row.UpstreamVariants)
		if err != nil {
			return Template{}, false
		}
		sum := sha256.Sum256(raw)
		t.Revision += ":sku-" + hex.EncodeToString(sum[:8])
	}
	return t, ok
}

func matchesVariant(when, params map[string]any) bool {
	for key, v := range when {
		if !reflect.DeepEqual(v, params[key]) {
			return false
		}
	}
	return true
}

func (v UpstreamVariants) resolve(base string, params map[string]any) string {
	best := 0
	for _, rule := range v {
		if len(rule.When) > best && matchesVariant(rule.When, params) {
			best, base = len(rule.When), rule.UpstreamModel
		}
	}
	return base
}

func overlaps(a, b map[string]any) bool {
	for k, v := range a {
		if x, ok := b[k]; ok && !reflect.DeepEqual(v, x) {
			return false
		}
	}
	return true
}

func (v UpstreamVariants) validate(m PublicModel) error {
	if len(v) > 64 || len(v) > 0 && (m.Kind == "chat" || m.AvatarMode != "") {
		return ErrInvalid
	}
	fields := map[string]Field{}
	for _, f := range m.Fields {
		fields[f.Key] = f
	}
	for i, r := range v {
		if len(r.When) == 0 || !mediaModelID.MatchString(r.UpstreamModel) ||
			strings.Contains(r.UpstreamModel, "..") || strings.Contains(r.UpstreamModel, "//") ||
			m.ID == geminiVeoTemplate && !ValidGeminiModelID(r.UpstreamModel) {
			return ErrInvalid
		}
		for key, x := range r.When {
			f, ok := fields[key]
			if !ok || !validParameter(f, x) {
				return ErrInvalid
			}
		}
		for _, other := range v[:i] {
			if len(r.When) == len(other.When) && overlaps(r.When, other.When) {
				return ErrInvalid
			}
		}
	}
	return nil
}

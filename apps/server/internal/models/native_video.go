package models

import (
	"net/url"
	"strings"

	"gorm.io/gorm"
)

const geminiVeoTemplate = "gemini:veo-3.1-compatible"

func (t Template) allowsVideoEndpoint(baseURL string) bool {
	return t.Adapter != "gemini-veo" || compatibleVeoEndpoint(baseURL)
}

func compatibleVeoEndpoint(baseURL string) bool {
	// The legacy Developer API preview has shut down. Vertex has a different contract.
	u, err := url.Parse(baseURL)
	if err != nil || u.Hostname() == "" {
		return false
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	return !strings.HasSuffix(host, ".googleapis.com")
}

func validateNativeVideoConnectionEdit(tx *gorm.DB, id string, in ConnectionInput, target string) error {
	if in.Provider != "gemini" || !*in.Enabled || compatibleVeoEndpoint(target) {
		return nil
	}
	var active int64
	if err := tx.Model(&Published{}).Where(
		"connection_id=? AND template_id=? AND enabled AND archived_at IS NULL", id, geminiVeoTemplate,
	).Count(&active).Error; err != nil {
		return err
	}
	if active > 0 {
		return ErrInvalid
	}
	return nil
}

func (p MediaProtocol) NativeVideoCancellation(provider string) bool {
	return p.Manifest == nil && (provider == "volcengine" && p.Path == ArkVideoPath ||
		provider == "gemini" && p.Path == GeminiVideoPath)
}

package assets

import (
	"errors"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

const AudioReferenceBytes = 16 * 1024 * 1024

func ScopedAudioReference(tx *gorm.DB, id, scopeID string) (Asset, error) {
	var a Asset
	err := tx.Table("audio_assets").Where("id=? AND scope_id=?", id, scopeID).Take(&a).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return a, scope.ErrNotFound
	}
	if err != nil {
		return a, err
	}
	if a.ByteSize <= 0 || a.ByteSize > AudioReferenceBytes ||
		a.ContentType != "audio/mpeg" && a.ContentType != "audio/wav" {
		return a, ErrInvalid
	}
	return a, nil
}

package scope

import (
	"encoding/hex"
	"errors"
	"gorm.io/gorm"
	"strings"
)

var ErrFeatureUnavailable = errors.New("scope_feature_unavailable")

// DefaultPersonal is used by legacy personal-only Go writers. Scope is never
// inferred from an owner when reading an existing resource.
func DefaultPersonal(tx *gorm.DB, actor string, id *string) error {
	if *id != "" {
		return nil
	}
	if err := EnsurePersonal(tx, actor); err != nil {
		return err
	}
	*id = PersonalID(actor)
	return nil
}

// Resource authorizes the persisted scope without replacing the acting user.
// The caller keeps this transaction open through the business read/write.
func Resource(tx *gorm.DB, actor, table, id string, action Action) (Principal, error) {
	if !validResourceID(id) {
		return Principal{}, ErrNotFound
	}
	switch table {
	case "canvases", "image_tasks", "image_assets", "video_assets", "audio_assets":
	default:
		return Principal{}, ErrNotFound
	}
	var row struct{ ScopeID string }
	if err := tx.Table(table).Select("scope_id").Where("id=?", id).Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return Principal{}, ErrNotFound
		}
		return Principal{}, err
	}
	return Resolve(tx, actor, row.ScopeID, action)
}

// LockResources serializes quota accounting between different team members.
// Call after scope authorization and before canvas/task row locks.
func LockResources(tx *gorm.DB, id string) error {
	return tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 95))", id).Error
}

func validResourceID(id string) bool {
	if len(id) != 36 || id[8] != '-' || id[13] != '-' || id[18] != '-' || id[23] != '-' {
		return false
	}
	_, err := hex.DecodeString(strings.ReplaceAll(id, "-", ""))
	return err == nil
}

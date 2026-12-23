package models

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// CuratedSelections is an explicit release-reviewed selection, not a guess based on SKU names
// or insertion times. Full templates remain available to historical job snapshots.
var curatedSelections = sync.OnceValue(func() map[string]map[string][]string {
	raw, _ := catalogFiles.ReadFile("curated_catalog.json")
	var rows map[string]map[string][]string
	if json.Unmarshal(raw, &rows) != nil {
		panic("invalid curated catalog")
	}
	return rows
})

func CuratedSelection(kind, id string) bool {
	for _, ids := range curatedSelections()[kind] {
		for _, candidate := range ids {
			if candidate == id {
				return true
			}
		}
	}
	return false
}

func (row Published) canArchive() bool { return row.ConnectionID != "" }

// ArchiveModel removes a binding from management and new execution without deleting the row
// referenced by tasks/runs. Its version check shares the normal configuration write lock.
func (s *Directory) ArchiveModel(ctx context.Context, id string, version int64) error {
	if !ValidID(id) || version < 1 {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := LockCatalogTx(tx); err != nil {
			return err
		}
		var row Published
		if err := ChannelModels(tx).Clauses(clause.Locking{Strength: "UPDATE"}).
			First(&row, "id = ?", id).Error; err != nil {
			return LookupError(err)
		}
		if !row.canArchive() {
			return ErrInvalid
		}
		if row.Version != version {
			return ErrConflict
		}
		result := tx.Model(&Published{}).Where("id = ? AND version = ? AND archived_at IS NULL", id, version).Updates(map[string]any{"enabled": false, "archived_at": time.Now().UTC(), "version": version + 1})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrConflict
		}
		return nil
	})
}

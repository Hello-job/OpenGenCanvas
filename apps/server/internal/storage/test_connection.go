package storage

import (
	"context"
	"encoding/json"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/platform"
	"time"
)

func (s *Store) Test(ctx context.Context, actor string, version int64) (Setting, error) {
	if e := platform.RequireAdmin(s.db.WithContext(ctx), actor); e != nil {
		return Setting{}, e
	}
	row, selected, e := readSelection(s.db.WithContext(ctx))
	if e != nil {
		return Setting{}, e
	}
	if row.Version != version {
		return Setting{}, platform.ErrConflict
	}
	testErr := s.testProfile(ctx, selected.ProfileID)
	// Keep a safe result even when the caller disconnects; a different saved
	// version must never inherit the result of this test.
	save, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	e = s.db.WithContext(save).Transaction(func(tx *gorm.DB) error {
		if e := platform.RequireAdmin(tx, actor); e != nil {
			return e
		}
		var latest platform.Setting
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&latest, "key = ?", "storage").Error; e != nil {
			return e
		}
		if latest.Version != version {
			return platform.ErrConflict
		}
		now := time.Now().UTC()
		selected.LastTestedAt = &now
		selected.LastTestOK = testErr == nil
		selected.LastTestError = ""
		if testErr != nil {
			selected.LastTestError = ErrTest.Error()
		}
		data, e := json.Marshal(selected)
		if e != nil {
			return e
		}
		return tx.Model(&latest).Update("value", string(data)).Error
	})
	if e != nil {
		return Setting{}, e
	}
	return s.Get(save)
}

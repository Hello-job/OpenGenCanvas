package generation

import (
	"context"
	"strings"
	"time"

	"gorm.io/gorm"
)

func (s *Service) UpdateImageCreation(
	ctx context.Context, user, id string, in ImageCreationUpdate,
) (ImageCreation, error) {
	var out ImageCreation
	if in.Revision < 0 || len([]rune(in.Title)) > 120 || (in.Title == "" && in.FinalVersionID == "") {
		return out, ErrInvalid
	}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, err := imageCreationRow(tx, user, in.ScopeID, id, true)
		if err != nil {
			return err
		}
		if row.Revision != in.Revision {
			return ErrConflict
		}
		values := map[string]any{"revision": row.Revision + 1, "updated_at": time.Now().UTC()}
		if in.Title != "" {
			title := strings.TrimSpace(in.Title)
			if title == "" {
				return ErrInvalid
			}
			values["title"] = title
		}
		if in.FinalVersionID != "" {
			if err := s.validateFinalImageVersion(tx, user, id, in.FinalVersionID); err != nil {
				return err
			}
			values["final_version_id"] = in.FinalVersionID
		}
		return tx.Model(&row).Updates(values).Error
	})
	if err != nil {
		return out, err
	}
	return s.ImageCreation(ctx, user, in.ScopeID, id)
}

func (s *Service) validateFinalImageVersion(tx *gorm.DB, user, creationID, versionID string) error {
	if !validID(versionID) {
		return ErrInvalid
	}
	var version ImageCreationVersion
	if err := tx.Where("id=? AND creation_id=?", versionID, creationID).First(&version).Error; err != nil {
		return ErrNotFound
	}
	versions := []ImageCreationVersion{version}
	if err := s.hydrateImageVersions(tx, user, versions); err != nil {
		return err
	}
	if !imageVersionComplete(versions[0]) {
		return ErrConflict
	}
	return nil
}

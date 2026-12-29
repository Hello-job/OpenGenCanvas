package storefront

import (
	"context"
	"slices"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/models"
)

type ConnectionDeletion struct {
	Preview        string   `json:"preview"`
	ModelCount     int      `json:"modelCount"`
	AffectedModels []string `json:"affectedModels"`
}

func (s *Service) PreviewConnectionDeletion(ctx context.Context, id string) (ConnectionDeletion, error) {
	var preview ConnectionDeletion
	if !models.ValidID(id) {
		return preview, models.ErrNotFound
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		preview, err = s.connectionDeletion(ctx, tx, id)
		return err
	})
	return preview, err
}

func (s *Service) connectionDeletion(ctx context.Context, tx *gorm.DB, id string) (ConnectionDeletion, error) {
	out := ConnectionDeletion{AffectedModels: []string{}}
	if err := models.LockCatalogTx(tx); err != nil {
		return out, err
	}
	var row models.Connection
	err := tx.Select("id", "version", "enabled").Clauses(clause.Locking{Strength: "UPDATE"}).
		Take(&row, "id=?", id).Error
	if err != nil {
		return out, models.LookupError(err)
	}
	var bindings []struct {
		models.OrderItem
		Name    string
		Enabled bool
	}
	err = tx.Model(&models.Published{}).Select("id", "version", "name", "enabled").
		Where("connection_id=? AND archived_at IS NULL", id).
		Order("id").Find(&bindings).Error
	if err != nil {
		return out, err
	}
	affected, err := s.WithDB(tx).publicationDependencies(ctx, true)
	if err != nil {
		return out, err
	}
	out.AffectedModels = append(out.AffectedModels, affected[id]...)
	listings, err := All(tx)
	if err != nil {
		return out, err
	}
	for _, binding := range bindings {
		if row.Enabled && binding.Enabled && listings[binding.ID].Enabled {
			out.AffectedModels = append(out.AffectedModels, binding.Name)
		}
	}
	slices.Sort(out.AffectedModels)
	out.AffectedModels = slices.Compact(out.AffectedModels)
	out.ModelCount = len(bindings)
	out.Preview = models.Fingerprint([]any{id, row.Version, bindings, out.AffectedModels})
	return out, nil
}

// DeleteConnection erases the live credential and retires every binding. Frozen
// execution snapshots and the identifiers used by historical records remain valid.
func (s *Service) DeleteConnection(ctx context.Context, id, preview string) error {
	if !models.ValidID(id) || len(preview) != 32 {
		return models.ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		latest, err := s.connectionDeletion(ctx, tx, id)
		if err != nil {
			return err
		}
		if preview != latest.Preview {
			return models.ErrConflict
		}
		now := time.Now().UTC()
		err = tx.Model(&models.Published{}).Where("connection_id=? AND archived_at IS NULL", id).
			Updates(map[string]any{"enabled": false, "archived_at": now, "version": gorm.Expr("version+1")}).Error
		if err != nil {
			return err
		}
		result := tx.Model(&models.Connection{}).Where("id=?", id).Updates(map[string]any{
			"enabled": false, "encrypted_key": []byte{}, "encrypted_headers": nil, "deleted_at": now,
			"version": gorm.Expr("version+1"),
		})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return models.ErrConflict
		}
		return nil
	})
}

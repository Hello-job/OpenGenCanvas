package storefront

import (
	"context"
	"slices"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
)

type BatchArchiveItem struct {
	models.OrderItem
	AffectedModels []string `json:"affectedModels"`
}

func (s *Service) ArchiveModels(ctx context.Context, items []BatchArchiveItem) error {
	if len(items) == 0 || len(items) > 100 {
		return models.ErrInvalid
	}
	ids := make([]string, 0, len(items))
	seen := map[string]bool{}
	for _, item := range items {
		if !models.ValidID(item.ID) || item.Version < 1 || seen[item.ID] {
			return models.ErrInvalid
		}
		seen[item.ID] = true
		ids = append(ids, item.ID)
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := models.LockCatalogTx(tx); err != nil {
			return err
		}
		var rows []models.Published
		if err := models.ChannelModels(tx).Where("id IN ?", ids).Find(&rows).Error; err != nil {
			return err
		}
		affected, err := s.WithDB(tx).publicationDependencies(ctx, false)
		if err != nil {
			return err
		}
		if !matchesArchivePreview(rows, affected, items) {
			return models.ErrConflict
		}
		return tx.Model(&models.Published{}).Where("id IN ?", ids).Updates(map[string]any{"enabled": false,
			"archived_at": time.Now().UTC(), "version": gorm.Expr("version + 1")}).Error
	})
}

func matchesArchivePreview(rows []models.Published, affected map[string][]string, items []BatchArchiveItem) bool {
	if len(rows) != len(items) {
		return false
	}
	versions := map[string]int64{}
	for _, row := range rows {
		versions[row.ID] = row.Version
	}
	for _, item := range items {
		if versions[item.ID] != item.Version || !slices.Equal(affected[item.ID], item.AffectedModels) {
			return false
		}
	}
	return true
}

package storefront

import (
	"context"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/models"
)

func (s *Service) Connections(ctx context.Context) ([]models.Connection, error) {
	rows, err := s.Directory.Connections(ctx)
	if err != nil {
		return nil, err
	}
	affected, err := s.publicationDependencies(ctx, true)
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].AffectedModels = affected[rows[i].ID]
	}
	return rows, nil
}
func (s *Service) Models(ctx context.Context) ([]models.Published, error) {
	rows, err := s.Directory.Models(ctx)
	if err != nil {
		return nil, err
	}
	affected, err := s.publicationDependencies(ctx, false)
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].AffectedModels = affected[rows[i].ID]
	}
	return rows, nil
}

// Serialize disabling receipt collection with publication of receipt-based prices.
func (s *Service) SaveConnection(ctx context.Context, id string, in models.ConnectionInput) (models.Connection, error) {
	if id == "" || in.NewAPIReceipts == nil || *in.NewAPIReceipts {
		return s.Directory.SaveConnection(ctx, id, in)
	}
	if !models.ValidID(id) {
		return models.Connection{}, models.ErrNotFound
	}
	var saved models.Connection
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		scoped := s.Directory.WithDB(tx)
		if err := scoped.LockCatalog(); err != nil {
			return err
		}
		var row models.Connection
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "id=?", id).Error; err != nil {
			return models.LookupError(err)
		}
		if row.Version != in.Version {
			return models.ErrConflict
		}
		if row.NewAPIReceipts {
			var count int64
			err := tx.Table("published_models m").
				Joins("JOIN model_price_books b ON b.model_id=m.id").
				Joins("JOIN model_price_revisions p ON p.id=b.revision_id").
				Where("m.connection_id=? AND m.archived_at IS NULL", row.ID).
				Where("p.rules->0->>'settlement'='new_api_quota' AND COALESCE(p.rules->0->>'gatewayFixedRate','')=''").
				Count(&count).Error
			if err != nil {
				return err
			}
			if count > 0 {
				return models.ErrInvalid
			}
		}

		var err error
		saved, err = scoped.SaveConnection(ctx, id, in)
		return err
	})
	return saved, err
}

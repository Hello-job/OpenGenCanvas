package models

import (
	"context"
	"slices"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type ConnectionOrder struct {
	ExpectedIDs []string `json:"expectedIds"`
	IDs         []string `json:"ids"`
}

// ReorderConnections changes display order without invalidating credentials or capability revisions.
func (s *Directory) ReorderConnections(ctx context.Context, in ConnectionOrder) error {
	if len(in.IDs) == 0 || len(in.IDs) > 1000 || len(in.IDs) != len(in.ExpectedIDs) {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := LockCatalogTx(tx); err != nil {
			return err
		}
		var rows []Connection
		if err := tx.Select("id", "provider", "sort_order").Clauses(clause.Locking{Strength: "UPDATE"}).
			Order("sort_order,created_at,id").Find(&rows).Error; err != nil {
			return err
		}
		return s.applyConnectionOrder(tx, rows, in)
	})
}

func (s *Directory) applyConnectionOrder(tx *gorm.DB, rows []Connection, in ConnectionOrder) error {
	current := make([]string, len(rows))
	for i, row := range rows {
		current[i] = row.ID
	}
	if !slices.Equal(current, in.ExpectedIDs) {
		return ErrConflict
	}
	ids := slices.Clone(in.IDs)
	slices.Sort(ids)
	slices.Sort(current)
	if !slices.Equal(current, ids) {
		return ErrInvalid
	}
	for i, id := range in.IDs {
		if id == rows[i].ID && rows[i].SortOrder == i {
			continue
		}
		if err := tx.Model(&Connection{}).Where("id=?", id).UpdateColumn("sort_order", i).Error; err != nil {
			return err
		}
	}
	return nil
}

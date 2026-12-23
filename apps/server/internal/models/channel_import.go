package models

import (
	"context"

	"gorm.io/gorm"
)

// ImportChannelModels uses the normal model validators for every draft. The shared
// configuration lock protects the directory version and rolls back partial batches.
func (s *Directory) ImportChannelModels(
	ctx context.Context, id string, version int64, inputs []ModelInput,
) ([]Published, error) {
	if !ValidID(id) || version < 1 || len(inputs) == 0 || len(inputs) > 100 {
		return nil, ErrInvalid
	}
	rows := make([]Published, 0, len(inputs))
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := LockCatalogTx(tx); err != nil {
			return err
		}
		var conn Connection
		if err := tx.First(&conn, "id=?", id).Error; err != nil {
			return LookupError(err)
		}
		if conn.Version != version {
			return ErrConflict
		}
		directory := s.WithDB(tx)
		for _, input := range inputs {
			if input.ConnectionID != id || input.Enabled == nil || *input.Enabled || input.Version != 0 {
				return ErrInvalid
			}
			row, err := directory.SaveModel(ctx, "", input)
			if err != nil {
				return err
			}
			rows = append(rows, row)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return rows, nil
}

package generation

import (
	"context"
	"encoding/json"
	"errors"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

type ImageToolReuse struct {
	Task       Task    `json:"task"`
	References []Asset `json:"references"`
	Count      int     `json:"count"`
}

func (s *Service) toolImageTx(tx *gorm.DB, user, scopeID, id string) (Task, error) {
	if !validID(id) || scopeID == "" {
		return Task{}, ErrInvalid
	}
	if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
		return Task{}, err
	}
	var row Task
	if err := tx.Where("id=? AND scope_id=? AND source=?", id, scopeID, ImageToolSource).First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return Task{}, ErrNotFound
		}
		return Task{}, err
	}
	rows, err := s.views(tx, user, []Task{row})
	if err != nil {
		return Task{}, err
	}
	return rows[0], nil
}

func (s *Service) ToolImage(ctx context.Context, user, scopeID, id string) (Task, error) {
	var out Task
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		out, err = s.toolImageTx(tx, user, scopeID, id)
		return err
	})
	return out, err
}

// ToolImageInput authorizes every original reference; a missing input fails the whole read.
func (s *Service) ToolImageInput(ctx context.Context, user, scopeID, id string) (ImageToolReuse, error) {
	out := ImageToolReuse{References: []Asset{}}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		out.Task, err = s.toolImageTx(tx, user, scopeID, id)
		if err != nil {
			return err
		}
		raw, err := json.Marshal([]string{id})
		if err != nil {
			return err
		}
		var receipt imageToolReceipt
		if err := tx.Where("scope_id=? AND task_ids @> ?::jsonb", scopeID, string(raw)).
			First(&receipt).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrConflict
			}
			return err
		}
		var ids []string
		if json.Unmarshal([]byte(receipt.TaskIDs), &ids) != nil || len(ids) < 1 || len(ids) > 12 {
			return ErrConflict
		}
		out.Count = len(ids)
		if len(out.Task.InputAssetIDs) == 0 {
			return nil
		}
		rows := []Asset{}
		if err := tx.Where("id IN ? AND scope_id=?", out.Task.InputAssetIDs, scopeID).Find(&rows).Error; err != nil {
			return err
		}
		byID := map[string]Asset{}
		for _, row := range rows {
			byID[row.ID] = row
		}
		for _, assetID := range out.Task.InputAssetIDs {
			asset, ok := byID[assetID]
			if !ok {
				return ErrNotFound
			}
			asset.URL = "/api/v1/image-assets/" + asset.ID
			out.References = append(out.References, asset)
		}
		return nil
	})
	return out, err
}

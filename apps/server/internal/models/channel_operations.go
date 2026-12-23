package models

import (
	"context"
	"strings"
	"unicode"

	"gorm.io/gorm"
)

func normalizeModelTags(values []string) ([]string, error) {
	if len(values) > 8 {
		return nil, ErrInvalid
	}
	tags := make([]string, 0, len(values))
	seen := map[string]bool{}
	for _, value := range values {
		value = strings.TrimSpace(value)
		key := strings.ToLower(value)
		if value == "" || len([]rune(value)) > 24 || strings.ContainsFunc(value, unicode.IsControl) || seen[key] {
			return nil, ErrInvalid
		}
		seen[key] = true
		tags = append(tags, value)
	}
	return tags, nil
}

type ChannelPresentationInput struct {
	Version     int64    `json:"version"`
	Tags        []string `json:"tags"`
	Icon        *string  `json:"icon,omitempty"`
	Description *string  `json:"description,omitempty"`
}

func (s *Directory) SetModelTags(ctx context.Context, id string, version int64, values []string) error {
	return s.SetChannelPresentation(ctx, id, ChannelPresentationInput{Version: version, Tags: values})
}

func (s *Directory) SetChannelPresentation(ctx context.Context, id string, in ChannelPresentationInput) error {
	if !ValidID(id) || in.Version < 1 || in.Tags == nil {
		return ErrInvalid
	}
	tags, err := normalizeModelTags(in.Tags)
	if err != nil {
		return err
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := LockCatalogTx(tx); err != nil {
			return err
		}
		var row Published
		if err := ChannelModels(tx).Take(&row, "id = ?", id).Error; err != nil {
			return LookupError(err)
		}
		if row.Version != in.Version {
			return ErrConflict
		}
		p := Presentation{Icon: row.DisplayIcon, Description: row.DisplayDescription}
		if in.Icon != nil {
			p.Icon = *in.Icon
		}
		if in.Description != nil {
			p.Description = strings.TrimSpace(*in.Description)
		}
		if !p.Valid() {
			return ErrInvalid
		}
		row.Tags, row.DisplayIcon, row.DisplayDescription = tags, p.Icon, p.Description
		row.Version++
		columns := []string{"Tags", "DisplayIcon", "DisplayDescription", "Version", "UpdatedAt"}
		return tx.Model(&row).Select(columns).Updates(&row).Error
	})
}

func (s *Directory) ReorderChannelModels(ctx context.Context, connectionID string, items []OrderItem) error {
	if !ValidID(connectionID) || len(items) == 0 || len(items) > 1000 {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := LockCatalogTx(tx); err != nil {
			return err
		}
		var rows []Published
		if err := ChannelModels(tx).Where("connection_id = ?", connectionID).
			Order("sort_order,created_at,id").Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) != len(items) {
			return ErrConflict
		}
		return saveChannelOrder(tx, rows, items)
	})
}

func saveChannelOrder(tx *gorm.DB, rows []Published, items []OrderItem) error {
	versions := map[string]int64{}
	for _, row := range rows {
		versions[row.ID] = row.Version
	}
	for i, item := range items {
		if version, ok := versions[item.ID]; !ok || version != item.Version {
			return ErrConflict
		}
		delete(versions, item.ID)
		// Keep the list positioned alongside other channels. Repair duplicate legacy sort values.
		sort := rows[0].SortOrder + i
		if err := tx.Model(&Published{}).Where("id = ?", item.ID).
			Updates(map[string]any{"sort_order": sort, "version": item.Version + 1}).Error; err != nil {
			return err
		}
	}
	return nil
}

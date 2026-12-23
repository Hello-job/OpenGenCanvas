package assets

import (
	"context"
	"encoding/base64"
	"gorm.io/gorm"
	"openmera.local/server/internal/scope"
	"strings"
	"time"
)

type LibraryItem struct {
	Kind  string `json:"kind"`
	Asset Asset  `json:"asset"`
}
type LibraryPage struct {
	Items      []LibraryItem `json:"items"`
	NextCursor *string       `json:"nextCursor"`
}

func (s *Service) List(ctx context.Context, actor, scopeID, kind, cursor string) (LibraryPage, error) {
	page := LibraryPage{Items: []LibraryItem{}}
	table := mediaTable(kind)
	if table == "" || len(cursor) > 300 {
		return page, ErrInvalid
	}
	var before time.Time
	var beforeID string
	if cursor != "" {
		raw, err := base64.RawURLEncoding.DecodeString(cursor)
		if err != nil {
			return page, ErrInvalid
		}
		parts := strings.SplitN(string(raw), "|", 2)
		if len(parts) != 2 || !validID(parts[1]) {
			return page, ErrInvalid
		}
		before, err = time.Parse(time.RFC3339Nano, parts[0])
		if err != nil {
			return page, ErrInvalid
		}
		beforeID = parts[1]
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, actor, scopeID, scope.Read); err != nil {
			return err
		}
		q := tx.Table(table).Where("scope_id=?", scopeID).Order("created_at DESC,id DESC").Limit(51)
		if kind == "image" {
			q = q.Where("NOT EXISTS (SELECT 1 FROM image_style_preview_tasks p WHERE p.task_id=image_assets.task_id)")
		}
		if cursor != "" {
			q = q.Where("created_at<? OR (created_at=? AND id<?)", before, before, beforeID)
		}
		var rows []Asset
		if err := q.Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) > 50 {
			last := rows[49]
			value := base64.RawURLEncoding.EncodeToString([]byte(last.CreatedAt.UTC().Format(time.RFC3339Nano) + "|" + last.ID))
			page.NextCursor = &value
			rows = rows[:50]
		}
		for _, asset := range rows {
			asset.URL = "/api/v1/" + kind + "-assets/" + asset.ID
			page.Items = append(page.Items, LibraryItem{Kind: kind, Asset: asset})
		}
		return nil
	})
	return page, err
}

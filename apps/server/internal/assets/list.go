package assets

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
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

func (s *Service) List(
	ctx context.Context, actor, scopeID, kind, cursor string, filters ...string,
) (LibraryPage, error) {
	page := LibraryPage{Items: []LibraryItem{}}
	table := mediaTable(kind)
	if table == "" || len(cursor) > 300 {
		return page, ErrInvalid
	}
	before, beforeID, err := parseLibraryCursor(cursor)
	if err != nil {
		return page, err
	}
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, actor, scopeID, scope.Read); err != nil {
			return err
		}
		q := tx.Table(table).Where("scope_id=?", scopeID).Order("created_at DESC,id DESC").Limit(51)
		if len(filters) > 0 && filters[0] != "" {
			if len([]rune(filters[0])) > 80 {
				return ErrInvalid
			}
			q = q.Where(`EXISTS (SELECT 1 FROM media_collections mc WHERE mc.asset_id=`+table+`.id
 AND mc.scope_id=? AND mc.kind=? AND (mc.folder=? OR jsonb_exists(mc.tags,?)))`,
				scopeID, kind, filters[0], filters[0])
		}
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

type CollectionInput struct {
	ScopeID string   `json:"scopeId"`
	Folder  string   `json:"folder"`
	Tags    []string `json:"tags"`
	Items   []struct {
		ID   string `json:"id"`
		Kind string `json:"kind"`
	} `json:"items"`
}

func (s *Service) Collect(ctx context.Context, actor string, in CollectionInput) error {
	folder := strings.TrimSpace(in.Folder)
	if folder == "" || len([]rune(folder)) > 80 || len(in.Items) == 0 || len(in.Items) > 1000 || len(in.Tags) > 20 {
		return ErrInvalid
	}
	if in.Tags == nil {
		in.Tags = []string{}
	}
	for i, t := range in.Tags {
		in.Tags[i] = strings.TrimSpace(t)
		if in.Tags[i] == "" || len([]rune(t)) > 80 {
			return ErrInvalid
		}
	}
	tags, err := json.Marshal(in.Tags)
	if err != nil {
		return err
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, actor, in.ScopeID, scope.Write); err != nil {
			return err
		}
		for _, item := range in.Items {
			if err := collectAsset(tx, in.ScopeID, item.Kind, item.ID, folder, string(tags)); err != nil {
				return err
			}
		}
		return nil
	})
}

func parseLibraryCursor(cursor string) (time.Time, string, error) {
	var before time.Time
	var beforeID string
	if cursor != "" {
		raw, err := base64.RawURLEncoding.DecodeString(cursor)
		if err != nil {
			return time.Time{}, "", ErrInvalid
		}
		parts := strings.SplitN(string(raw), "|", 2)
		if len(parts) != 2 || !validID(parts[1]) {
			return time.Time{}, "", ErrInvalid
		}
		before, err = time.Parse(time.RFC3339Nano, parts[0])
		if err != nil {
			return time.Time{}, "", ErrInvalid
		}
		beforeID = parts[1]
	}
	return before, beforeID, nil
}

func collectAsset(tx *gorm.DB, scopeID, kind, id, folder, tags string) error {
	table := mediaTable(kind)
	if table == "" || !validID(id) {
		return ErrInvalid
	}
	q := tx.Table(table).Where("id=? AND scope_id=?", id, scopeID)
	if kind == "image" {
		q = q.Where("NOT EXISTS (SELECT 1 FROM image_style_preview_tasks p WHERE p.task_id=image_assets.task_id)")
	}
	var n int64
	if err := q.Count(&n).Error; err != nil {
		return err
	}
	if n != 1 {
		return ErrInvalid
	}
	return tx.Exec(`INSERT INTO media_collections(scope_id,kind,asset_id,folder,tags)
 VALUES(?,?,?,?,?::jsonb) ON CONFLICT(scope_id,kind,asset_id,folder) DO UPDATE SET tags=EXCLUDED.tags`,
		scopeID, kind, id, folder, tags).Error
}

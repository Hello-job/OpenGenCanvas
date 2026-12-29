package generation

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/scope"
)

type ImageCreationDraft struct {
	References []Asset         `json:"references" gorm:"-"`
	UserID     string          `json:"-" gorm:"primaryKey"`
	ScopeID    string          `json:"scopeId" gorm:"primaryKey"`
	Context    string          `json:"context" gorm:"primaryKey"`
	Revision   int64           `json:"revision"`
	DataJSON   string          `json:"-" gorm:"column:data;type:jsonb"`
	Data       *ImageToolInput `json:"data" gorm:"-"`
	UpdatedAt  time.Time       `json:"updatedAt"`
}

func (ImageCreationDraft) TableName() string { return "image_creation_drafts" }

type ImageCreationDraftInput struct {
	ScopeID  string         `json:"scopeId"`
	Context  string         `json:"context"`
	Revision int64          `json:"revision"`
	Data     ImageToolInput `json:"data"`
}

func studioProjectScope(tx *gorm.DB, scopeID, project string) error {
	if !validID(project) {
		return ErrInvalid
	}
	var count int64
	err := tx.Table("canvases").Where("id=? AND scope_id=? AND studio_kind IN ?",
		project, scopeID, []string{"marketing", "commerce-drama"}).Count(&count).Error
	if err != nil {
		return err
	}
	if count != 1 {
		return ErrNotFound
	}
	return nil
}

func studioDraftProject(key string) string {
	rest, ok := strings.CutPrefix(key, "studio:")
	if !ok {
		return ""
	}
	id, _, _ := strings.Cut(rest, ":")
	return id
}
func (in ImageCreationDraftInput) validateProject(tx *gorm.DB) error {
	project := studioDraftProject(in.Context)
	if project == "" {
		return nil
	}
	if in.Data.Creation == nil || in.Data.Creation.StudioProjectID != project {
		return ErrInvalid
	}
	return studioProjectScope(tx, in.ScopeID, project)
}
func validImageDraftContext(key string) bool {
	if key == "new" || validID(key) {
		return true
	}
	if rest, ok := strings.CutPrefix(key, "studio:"); ok {
		id, tool, found := strings.Cut(rest, ":")
		return found && validID(id) && validProductTool(tool)
	}
	if tool, ok := strings.CutPrefix(key, "tool:"); ok {
		return validProductTool(tool) || isDedicatedImageTool(tool)
	}
	id, ok := strings.CutPrefix(key, "replica:")
	return ok && (validProductTool(id) || validID(id))
}

func (s *Service) ImageDraft(ctx context.Context, user, scopeID, key string) (ImageCreationDraft, error) {
	out := ImageCreationDraft{ScopeID: scopeID, Context: key, References: []Asset{}}
	if !validImageDraftContext(key) {
		return out, ErrInvalid
	}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
			return err
		}
		if project := studioDraftProject(key); project != "" {
			if err := studioProjectScope(tx, scopeID, project); err != nil {
				return err
			}
		}
		err := tx.Where("user_id=? AND scope_id=? AND context=?", user, scopeID, key).First(&out).Error
		if tool, named := strings.CutPrefix(key, "tool:"); named && errors.Is(err, gorm.ErrRecordNotFound) {
			// Older tool routes shared the new-image draft. Recover only this tool's input.
			var legacy ImageCreationDraft
			err = tx.Where("user_id=? AND scope_id=? AND context=?", user, scopeID, "new").
				Where("jsonb_typeof(data->'productSet') = 'object'").
				Where("COALESCE(NULLIF(data->'productSet'->>'tool', ''), 'product-set') = ?", tool).
				First(&legacy).Error
			if err == nil {
				out.DataJSON, out.UpdatedAt = legacy.DataJSON, legacy.UpdatedAt
			}
		}
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if json.Unmarshal([]byte(out.DataJSON), &out.Data) != nil {
			return ErrInvalid
		}
		out.References, err = draftReferences(tx, scopeID, out.Data.InputAssetIDs)
		return err
	})
	return out, err
}

func (s *Service) SaveImageDraft(
	ctx context.Context, user string, in ImageCreationDraftInput,
) (ImageCreationDraft, error) {
	out := ImageCreationDraft{}
	if !validImageDraftContext(in.Context) || in.Revision < 0 || in.Data.ScopeID != in.ScopeID ||
		len([]rune(in.Data.Prompt)) > 10000 || len(in.Data.InputAssetIDs) > 4 ||
		in.Data.Count < 1 || in.Data.Count > 12 {
		return out, ErrInvalid
	}
	raw, err := json.Marshal(in.Data)
	if err != nil || len(raw) > 64*1024 {
		return out, ErrInvalid
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, user, in.ScopeID, scope.Write); err != nil {
			return err
		}
		if err := in.validateProject(tx); err != nil {
			return err
		}
		// Serialize the initial insert and subsequent writes for this editor.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtext(?))",
			"image-draft:"+user+":"+in.ScopeID+":"+in.Context).Error; err != nil {
			return err
		}
		var row ImageCreationDraft
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("user_id=? AND scope_id=? AND context=?", user, in.ScopeID, in.Context).First(&row).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if row.Revision != in.Revision {
			return ErrConflict
		}
		if err := validateDraftAssets(tx, in.ScopeID, in.Data.InputAssetIDs); err != nil {
			return err
		}
		out = ImageCreationDraft{UserID: user, ScopeID: in.ScopeID, Context: in.Context,
			Revision: in.Revision + 1, DataJSON: string(raw), UpdatedAt: time.Now().UTC(), Data: &in.Data}
		out.References, err = draftReferences(tx, in.ScopeID, in.Data.InputAssetIDs)
		if err != nil {
			return err
		}
		return tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "user_id"}, {Name: "scope_id"}, {Name: "context"}},
			DoUpdates: clause.AssignmentColumns([]string{"revision", "data", "updated_at"}),
		}).Create(&out).Error
	})
	return out, err
}

func validateDraftAssets(tx *gorm.DB, scopeID string, ids []string) error {
	seen := map[string]bool{}
	for _, id := range ids {
		if !validID(id) || seen[id] {
			return ErrInvalid
		}
		seen[id] = true
	}
	if len(ids) == 0 {
		return nil
	}
	var count int64
	if err := tx.Model(&Asset{}).Where("id IN ? AND scope_id=?", ids, scopeID).Count(&count).Error; err != nil {
		return err
	}
	if count != int64(len(ids)) {
		return ErrNotFound
	}
	return nil
}

func draftReferences(tx *gorm.DB, scopeID string, ids []string) ([]Asset, error) {
	rows := []Asset{}
	if len(ids) == 0 {
		return rows, nil
	}
	if err := tx.Where("id IN ? AND scope_id=?", ids, scopeID).Find(&rows).Error; err != nil {
		return nil, err
	}
	byID := map[string]Asset{}
	for _, asset := range rows {
		asset.URL = "/api/v1/image-assets/" + asset.ID
		byID[asset.ID] = asset
	}
	out := make([]Asset, 0, len(ids))
	for _, id := range ids {
		asset, ok := byID[id]
		if !ok {
			return nil, ErrNotFound
		}
		out = append(out, asset)
	}
	return out, nil
}

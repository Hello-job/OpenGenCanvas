package generation

import (
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/platform"
	"strings"
	"time"
)

type ImageTemplateConfig struct {
	ID                 string         `json:"id" gorm:"primaryKey"`
	Version            int64          `json:"version"`
	DraftJSON          string         `json:"-" gorm:"column:draft;type:jsonb"`
	Draft              ImageTemplate  `json:"draft" gorm:"-"`
	PublishedRevision  *string        `json:"publishedRevision"`
	Published          *ImageTemplate `json:"published" gorm:"-"`
	Enabled            bool           `json:"enabled"`
	SortOrder          int            `json:"sortOrder"`
	PublishedSortOrder int            `json:"-"`
	CreatedBy          *string        `json:"-"`
	UpdatedBy          *string        `json:"-"`
	CreatedAt          time.Time      `json:"createdAt"`
	UpdatedAt          time.Time      `json:"updatedAt"`
}

func (ImageTemplateConfig) TableName() string { return "image_template_configs" }

type ImageTemplateAdminPage struct {
	Templates []ImageTemplateConfig `json:"templates"`
	Total     int64                 `json:"total"`
}
type ImageTemplateSaveInput struct {
	Version   int64         `json:"version"`
	SortOrder int           `json:"sortOrder"`
	Draft     ImageTemplate `json:"draft"`
}
type ImageTemplateAction struct {
	Version int64 `json:"version"`
	Enabled *bool `json:"enabled,omitempty"`
}
type ImageTemplateDetail struct {
	Template  ImageTemplateConfig     `json:"template"`
	Revisions []ImageTemplateRevision `json:"revisions"`
}

func templateAdminRow(tx *gorm.DB, id string, lock bool) (ImageTemplateConfig, error) {
	var row ImageTemplateConfig
	q := tx.Where("id=?", id)
	if lock {
		q = q.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	err := q.First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return row, ErrNotFound
	}
	if err != nil {
		return row, err
	}
	if err = json.Unmarshal([]byte(row.DraftJSON), &row.Draft); err != nil {
		return row, err
	}
	if row.PublishedRevision != nil {
		var published ImageTemplateRevision
		if err = tx.First(&published, "revision=?", *row.PublishedRevision).Error; err != nil {
			return row, err
		}
		if err = json.Unmarshal([]byte(published.SnapshotJSON), &row.Published); err != nil {
			return row, err
		}
	}
	return row, nil
}
func (s *Service) ImageTemplatesAdmin(
	ctx context.Context, actor, search, status string, page int,
) (ImageTemplateAdminPage, error) {
	out := ImageTemplateAdminPage{Templates: []ImageTemplateConfig{}}
	if len(search) > 200 ||
		page < 0 ||
		page > 10000 ||
		(status != "" && status != "published" && status != "draft" && status != "disabled") {
		return out, ErrInvalid
	}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.RequireAdmin(tx, actor); err != nil {
			return err
		}
		q := tx.Model(&ImageTemplateConfig{})
		if search != "" {
			q = q.Where("strpos(lower(draft->>'name'),lower(?))>0", search)
		}
		switch status {
		case "published":
			q = q.Where("enabled=true AND published_revision IS NOT NULL")
		case "draft":
			q = q.Where("published_revision IS NULL")
		case "disabled":
			q = q.Where("enabled=false AND published_revision IS NOT NULL")
		}
		if err := q.Count(&out.Total).Error; err != nil {
			return err
		}
		var rows []ImageTemplateConfig
		if err := q.Order("sort_order,id").Offset(page * 20).Limit(20).Find(&rows).Error; err != nil {
			return err
		}
		for _, row := range rows {
			value, err := templateAdminRow(tx, row.ID, false)
			if err != nil {
				return err
			}
			out.Templates = append(out.Templates, value)
		}
		return nil
	})
	return out, err
}
func (s *Service) ImageTemplateAdmin(ctx context.Context, actor, id string) (ImageTemplateDetail, error) {
	out := ImageTemplateDetail{Revisions: []ImageTemplateRevision{}}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.RequireAdmin(tx, actor); err != nil {
			return err
		}
		var err error
		out.Template, err = templateAdminRow(tx, id, false)
		if err != nil {
			return err
		}
		q := tx.Where("template_id=?", id).Order("published_at DESC,revision")
		if err = q.Find(&out.Revisions).Error; err != nil {
			return err
		}
		for index := range out.Revisions {
			r := &out.Revisions[index]
			if err = json.Unmarshal([]byte(r.SnapshotJSON), &r.Snapshot); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}
func (s *Service) SaveImageTemplate(
	ctx context.Context, actor, id string, in ImageTemplateSaveInput,
) (ImageTemplateConfig, error) {
	var out ImageTemplateConfig
	if in.Version < 0 || in.SortOrder < 0 || in.SortOrder > 100000 {
		return out, ErrInvalid
	}
	creating := id == ""
	if creating {
		id = newID()
	}
	if creating && in.Version != 0 {
		return out, ErrInvalid
	}
	if id == "free" || isDedicatedImageTool(id) || len(id) > 80 {
		return out, ErrInvalid
	}
	in.Draft.ID, in.Draft.Revision = id, ""
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.RequireAdmin(tx, actor); err != nil {
			return err
		}
		if err := validateImageTemplate(tx, in.Draft, false); err != nil {
			return err
		}
		row, err := templateAdminRow(tx, id, true)
		if errors.Is(err, ErrNotFound) && creating {
			row = ImageTemplateConfig{ID: id, CreatedBy: &actor, Version: 0}
		} else if err != nil {
			return err
		}
		if row.Version != in.Version {
			return ErrConflict
		}
		raw, err := json.Marshal(in.Draft)
		if err != nil {
			return err
		}
		row.DraftJSON, row.Draft = string(raw), in.Draft
		row.SortOrder, row.Version, row.UpdatedBy = in.SortOrder, row.Version+1, &actor
		row.UpdatedAt = time.Now().UTC()
		if creating {
			err = tx.Create(&row).Error
		} else {
			err = tx.Save(&row).Error
		}
		if err != nil {
			return err
		}
		out = row
		return nil
	})
	return out, err
}
func (s *Service) PublishImageTemplate(
	ctx context.Context, actor, id string, in ImageTemplateAction,
) (ImageTemplateConfig, error) {
	var out ImageTemplateConfig
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.RequireAdmin(tx, actor); err != nil {
			return err
		}
		row, err := templateAdminRow(tx, id, true)
		if err != nil {
			return err
		}
		if row.Version != in.Version {
			return ErrConflict
		}
		if in.Enabled != nil {
			if *in.Enabled && row.PublishedRevision == nil {
				return ErrInvalid
			}
			row.Enabled = *in.Enabled
		} else {
			if err := validateImageTemplate(tx, row.Draft, true); err != nil {
				return err
			}
			value := row.Draft
			value.Revision = newID()
			raw, err := json.Marshal(value)
			if err != nil {
				return err
			}
			revision := ImageTemplateRevision{Revision: value.Revision,
				TemplateID:   id,
				SnapshotJSON: string(raw),
				PublishedBy:  &actor,
				PublishedAt:  time.Now().UTC()}
			if err = tx.Create(&revision).Error; err != nil {
				return err
			}
			row.PublishedRevision, row.Published, row.Enabled = &value.Revision, &value, true
			row.PublishedSortOrder = row.SortOrder
		}
		row.Version, row.UpdatedBy, row.UpdatedAt = row.Version+1, &actor, time.Now().UTC()
		if err = tx.Save(&row).Error; err != nil {
			return err
		}
		out = row
		return nil
	})
	return out, err
}
func validateImageTemplate(tx *gorm.DB, t ImageTemplate, publish bool) error {
	if len([]rune(strings.TrimSpace(t.Name))) < 1 || len([]rune(t.Name)) > 80 || len([]rune(t.Prompt)) > 4000 ||
		len([]rune(t.DefaultPrompt)) > 3000 || len(t.Variables) > 12 || t.DefaultCount < 1 || t.DefaultCount > 4 ||
		t.MinReferences < 0 || t.MaxReferences < 1 || t.MaxReferences > 4 || t.MinReferences > t.MaxReferences {
		return ErrInvalid
	}
	if t.Category != "ecommerce" && t.Category != "poster" && t.Category != "photography" && t.Category != "social" {
		return ErrInvalid
	}
	if t.ProductTool != "" && !validProductTool(t.ProductTool) {
		return ErrInvalid
	}
	if t.ProductTool != "" && (t.MinReferences < 1 || t.MaxReferences > 3 && t.ProductTool == "detail-page") {
		return ErrInvalid
	}
	if (t.ProductTool == "product-retouch" || t.ProductTool == "product-recolor") && t.MaxReferences != 1 {
		return ErrInvalid
	}
	if t.ProductTool == "hot-seller-replicate" && t.MinReferences < 2 {
		return ErrInvalid
	}
	if err := validateTemplateVariables(t); err != nil {
		return err
	}
	if publish || t.PreviewURL != "" {
		return validateTemplateCover(tx, t.PreviewURL)
	}
	return nil
}
func validateTemplateVariables(t ImageTemplate) error {
	known := map[string]bool{}
	for _, field := range t.Variables {
		if !templateKeyPattern.MatchString(field.Key) ||
			known[field.Key] ||
			len([]rune(field.Label)) < 1 ||
			len([]rune(field.Label)) > 40 ||
			len([]rune(field.DefaultValue)) > 2000 ||
			len(field.Options) > 20 ||
			field.Options == nil {
			return ErrInvalid
		}
		known[field.Key] = true
		seen := map[string]bool{}
		for _, option := range field.Options {
			if strings.TrimSpace(option) == "" || len([]rune(option)) > 120 || seen[option] {
				return ErrInvalid
			}
			seen[option] = true
		}
		if field.DefaultValue != "" && len(field.Options) > 0 && !seen[field.DefaultValue] {
			return ErrInvalid
		}
	}
	used := map[string]bool{}
	for _, match := range templateVariablePattern.FindAllStringSubmatch(t.Prompt, -1) {
		if !known[match[1]] {
			return ErrInvalid
		}
		used[match[1]] = true
	}
	for key := range known {
		if !used[key] {
			return ErrInvalid
		}
	}
	remaining := templateVariablePattern.ReplaceAllString(t.Prompt, "")
	if strings.Contains(remaining, "{{") || strings.Contains(remaining, "}}") {
		return ErrInvalid
	}
	return nil
}

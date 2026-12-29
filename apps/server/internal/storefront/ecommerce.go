package storefront

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

var (
	ErrEcommerceUnavailable = errors.New("ecommerce_tool_unavailable")
	ErrEcommerceChanged     = errors.New("ecommerce_configuration_changed")
)

var EcommerceTools = []string{
	"product-set", "detail-page", "hot-seller-replicate", "product-retouch", "product-recolor",
}

type EcommerceConfig struct {
	AllowResolutionSelection bool           `json:"allowResolutionSelection"`
	Tool                     string         `json:"tool" gorm:"primaryKey"`
	ModelID                  *string        `json:"modelId"`
	Enabled                  bool           `json:"enabled"`
	TemplateRevision         string         `json:"templateRevision"`
	ParametersJSON           string         `json:"-" gorm:"column:parameters;type:jsonb"`
	Parameters               map[string]any `json:"parameters" gorm:"-"`
	Version                  int64          `json:"version"`
	UpdatedAt                time.Time      `json:"updatedAt"`
	ModelName                string         `json:"modelName" gorm:"-"`
}

func (EcommerceConfig) TableName() string { return "ecommerce_tool_configs" }

type EcommerceConfigInput struct {
	AllowResolutionSelection bool           `json:"allowResolutionSelection"`
	Version                  int64          `json:"version"`
	ModelID                  *string        `json:"modelId"`
	Enabled                  bool           `json:"enabled"`
	TemplateRevision         string         `json:"templateRevision"`
	Parameters               map[string]any `json:"parameters"`
}

type EcommercePublicConfig struct {
	AllowResolutionSelection bool                `json:"allowResolutionSelection,omitempty"`
	Tool                     string              `json:"tool"`
	Version                  int64               `json:"version"`
	Available                bool                `json:"available"`
	Reason                   string              `json:"reason"`
	Model                    *models.PublicModel `json:"model,omitempty"`
	Parameters               map[string]any      `json:"parameters"`
}

type EcommerceAdminPage struct {
	Tools  []EcommerceConfig    `json:"tools"`
	Models []models.PublicModel `json:"models"`
}

func ValidEcommerceTool(tool string) bool {
	for _, value := range EcommerceTools {
		if value == tool {
			return true
		}
	}
	return false
}

func EcommerceModelEligible(m models.PublicModel, tool string) bool {
	minimum := 1
	if tool == "hot-seller-replicate" {
		minimum = 2
	}
	return ValidEcommerceTool(tool) && m.Kind == "image" && m.CanGenerate && m.MaxImages >= minimum &&
		m.MinImages <= minimum && m.MinVideos == 0 && m.MaxVideos == 0
}

func ecommerceRows(tx *gorm.DB) ([]EcommerceConfig, error) {
	rows := []EcommerceConfig{}
	if err := tx.Order("tool").Find(&rows).Error; err != nil {
		return nil, err
	}
	for index := range rows {
		if json.Unmarshal([]byte(rows[index].ParametersJSON), &rows[index].Parameters) != nil {
			return nil, models.ErrInvalid
		}
	}
	return rows, nil
}

func (s *Service) EcommerceAdmin(ctx context.Context, actor string) (EcommerceAdminPage, error) {
	page := EcommerceAdminPage{Tools: []EcommerceConfig{}, Models: []models.PublicModel{}}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.RequireAdmin(tx, actor); err != nil {
			return err
		}
		var err error
		page.Tools, err = ecommerceRows(tx)
		if err != nil {
			return err
		}
		available, err := s.WithDB(tx).Public(ctx)
		if err != nil {
			return err
		}
		for _, model := range available {
			if model.Kind == "image" && model.CanGenerate {
				page.Models = append(page.Models, model)
			}
		}
		for index := range page.Tools {
			if page.Tools[index].ModelID != nil {
				var row models.Published
				if err := tx.Select("name").First(&row, "id=?", *page.Tools[index].ModelID).Error; err != nil {
					return err
				}
				page.Tools[index].ModelName = row.Name
			}
		}
		return nil
	})
	return page, err
}

func (s *Service) EcommercePublic(ctx context.Context) ([]EcommercePublicConfig, error) {
	result := []EcommercePublicConfig{}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		rows, err := ecommerceRows(tx)
		if err != nil {
			return err
		}
		available, err := s.WithDB(tx).Public(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			item := EcommercePublicConfig{Tool: row.Tool, Version: row.Version,
				Reason: "unconfigured", Parameters: map[string]any{}}
			if row.ModelID != nil {
				item.Reason = "disabled"
				if row.Enabled {
					item = s.WithDB(tx).ecommercePublicItem(ctx, row, available)
				}
			}
			result = append(result, item)
		}
		return nil
	})
	return result, err
}

func (s *Service) ecommercePublicItem(
	ctx context.Context, row EcommerceConfig, available []models.PublicModel,
) EcommercePublicConfig {
	item := EcommercePublicConfig{Tool: row.Tool, Version: row.Version,
		Reason: "model_unavailable", Parameters: map[string]any{}}
	for _, model := range available {
		if model.ID != *row.ModelID || !EcommerceModelEligible(model, row.Tool) {
			continue
		}
		if model.Revision != row.TemplateRevision {
			item.Reason = "model_changed"
			break
		}
		if _, err := s.ResolveExecution(ctx, model.ID, row.TemplateRevision, row.Parameters); err != nil {
			break
		}
		item.AllowResolutionSelection = row.AllowResolutionSelection
		item.Model, item.Parameters, item.Available, item.Reason = &model, row.Parameters, true, ""
		break
	}
	return item
}

func (s *Service) SaveEcommerce(
	ctx context.Context, actor, tool string, in EcommerceConfigInput,
) (EcommerceConfig, error) {
	row := EcommerceConfig{}
	if !ValidEcommerceTool(tool) || in.Version < 0 || in.Parameters == nil {
		return row, models.ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.RequireAdmin(tx, actor); err != nil {
			return err
		}
		if err := tx.Exec("SELECT pg_advisory_xact_lock(?)", int64(749082353)).Error; err != nil {
			return err
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "tool=?", tool).Error; err != nil {
			return err
		}
		if row.Version != in.Version {
			return ErrEcommerceChanged
		}
		if err := s.WithDB(tx).validateEcommerceConfig(ctx, tool, row, in); err != nil {
			return err
		}
		raw, err := json.Marshal(in.Parameters)
		if err != nil {
			return models.ErrInvalid
		}
		row.ModelID, row.Enabled, row.TemplateRevision = in.ModelID, in.Enabled, in.TemplateRevision
		row.AllowResolutionSelection = in.AllowResolutionSelection
		row.ParametersJSON, row.Parameters = string(raw), in.Parameters
		row.Version++
		row.UpdatedAt = time.Now().UTC()
		return tx.Save(&row).Error
	})
	return row, err
}

func (s *Service) validateEcommerceConfig(
	ctx context.Context, tool string, old EcommerceConfig, in EcommerceConfigInput,
) error {
	if in.AllowResolutionSelection && (tool != "product-set" || in.ModelID == nil) {
		return models.ErrInvalid
	}
	if in.ModelID == nil {
		if in.Enabled || in.TemplateRevision != "" || len(in.Parameters) != 0 {
			return models.ErrInvalid
		}
		return nil
	}
	// Disabling an unchanged binding remains possible after its model is unavailable.
	if !in.Enabled && old.AllowResolutionSelection == in.AllowResolutionSelection &&
		reflect.DeepEqual(old.ModelID, in.ModelID) && old.TemplateRevision == in.TemplateRevision {
		var previous map[string]any
		if json.Unmarshal([]byte(old.ParametersJSON), &previous) == nil && reflect.DeepEqual(previous, in.Parameters) {
			return nil
		}
	}
	resolved, err := s.ResolveExecution(ctx, *in.ModelID, in.TemplateRevision, in.Parameters)
	if err != nil {
		return err
	}
	if in.AllowResolutionSelection && !hasResolutionChoices(resolved.Model.Fields) {
		return models.ErrInvalid
	}
	if !EcommerceModelEligible(ecommerceExecutionModel(resolved), tool) {
		return models.ErrInvalid
	}
	return nil
}

func hasResolutionChoices(fields []models.Field) bool {
	for _, field := range fields {
		if field.Key == "resolution" && field.Kind == "choices" && len(field.Options) > 1 {
			return true
		}
	}
	return false
}

func ecommerceExecutionModel(resolved Execution) models.PublicModel {
	m := resolved.Model
	if resolved.Protocol != nil {
		m.MinImages, m.MaxImages = resolved.Protocol.MinImages, resolved.Protocol.MaxImages
		m.MinVideos, m.MaxVideos = resolved.Protocol.MinVideos, resolved.Protocol.MaxVideos
	}
	return m
}

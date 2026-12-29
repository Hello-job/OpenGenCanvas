package storefront

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/models"
)

const LogicalTemplate = "logical"

type LogicalRoute struct {
	ModelID        string `json:"-"`
	Version        int64  `json:"-"`
	ChannelModelID string `json:"channelModelId"`
	Priority       int    `json:"priority"`
	Weight         int    `json:"weight"`
	Enabled        bool   `json:"enabled"`
}

func (LogicalRoute) TableName() string { return "logical_model_routes" }

type LogicalModel struct {
	RoutingMode       string                              `json:"routingMode" gorm:"-:migration"`
	Presentation      models.Presentation                 `json:"presentation" gorm:"serializer:json;type:jsonb"`
	Overrides         map[string]models.ParameterOverride `json:"overrides" gorm:"serializer:json;type:jsonb"`
	AvailabilityError string                              `json:"availabilityError,omitempty" gorm:"-"`

	ID          string             `json:"id" gorm:"column:model_id;primaryKey"`
	Version     int64              `json:"version" gorm:"primaryKey;autoIncrement:false"`
	Name        string             `json:"name"`
	Enabled     bool               `json:"enabled"`
	PricePolicy string             `json:"pricePolicy"`
	Model       models.PublicModel `json:"model" gorm:"column:capability;serializer:json;type:jsonb"`
	Revision    string             `json:"-"`
	Routes      []LogicalRoute     `json:"routes" gorm:"-"`
}

func (LogicalModel) TableName() string { return "logical_model_revisions" }

type LogicalInput struct {
	RoutingMode  string                              `json:"routingMode,omitempty"`
	Presentation models.Presentation                 `json:"presentation,omitempty"`
	Overrides    map[string]models.ParameterOverride `json:"overrides,omitempty"`

	Name        string         `json:"name"`
	Version     int64          `json:"version"`
	Enabled     bool           `json:"enabled"`
	PricePolicy string         `json:"pricePolicy"`
	Routes      []LogicalRoute `json:"routes"`
}

func (s *Service) LogicalModels(ctx context.Context) ([]LogicalModel, error) {
	return s.logicalModels(ctx)
}

func (s *Service) logicalModels(ctx context.Context, ids ...string) ([]LogicalModel, error) {
	db := s.DB.WithContext(ctx)
	if len(ids) > 0 {
		db = db.Where("p.id IN ?", ids).Session(&gorm.Session{})
	}
	rows := []LogicalModel{}
	err := db.Table("logical_model_revisions AS r").Select("r.*").
		Joins("JOIN published_models p ON p.id=r.model_id AND p.version=r.version").
		Where("p.archived_at IS NULL").Order("p.sort_order,p.created_at,p.id").Find(&rows).Error
	if err != nil || len(rows) == 0 {
		return rows, err
	}
	byID := map[string]*LogicalModel{}
	for i := range rows {
		byID[rows[i].ID] = &rows[i]
	}
	var routes []LogicalRoute
	err = db.Table("logical_model_routes AS r").Select("r.*").
		Joins("JOIN published_models p ON p.id=r.model_id AND p.version=r.version").
		Where("p.archived_at IS NULL").Order("r.priority DESC,r.channel_model_id").Find(&routes).Error
	if err != nil {
		return nil, err
	}
	for _, r := range routes {
		m := byID[r.ModelID]
		if m == nil || m.Version != r.Version {
			return nil, models.ErrConflict
		}
		m.Routes = append(m.Routes, r)
	}
	for _, m := range rows {
		if len(m.Routes) == 0 {
			return nil, models.ErrConflict
		}
	}
	return rows, nil
}

func (s *Service) PricingDefinitions(ctx context.Context) ([]models.PricingDefinition, error) {
	defs, err := s.GatewayDefinitions(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.LogicalModels(ctx)
	if err != nil {
		return nil, err
	}
	tokens := map[string]bool{}
	for _, d := range defs {
		tokens[d.ID] = d.ReportsTokens()
	}
	for _, m := range rows {
		if m.PricePolicy == "unified" {
			reports := slices.ContainsFunc(m.Routes, func(r LogicalRoute) bool {
				return r.Enabled && tokens[r.ChannelModelID]
			})
			defs = append(defs, models.PricingDefinition{PublicModel: m.Model, ConnectionID: m.ID,
				ConnectionName: "前台模型", Provider: "logical", TokenMetering: reports})
		}
	}
	return defs, nil
}

func (s *Service) SaveLogical(ctx context.Context, id string, in LogicalInput) (LogicalModel, error) {
	var out LogicalModel
	in.Name = strings.TrimSpace(in.Name)
	if in.RoutingMode == "" {
		in.RoutingMode = "stable"
	}
	if in.Overrides == nil {
		in.Overrides = map[string]models.ParameterOverride{}
	}
	if !in.Presentation.Valid() || (in.RoutingMode != "stable" && in.RoutingMode != "request") {
		return out, models.ErrInvalid
	}

	if !models.ValidName(in.Name) || len(in.Routes) < 1 || len(in.Routes) > 64 ||
		(in.PricePolicy != "channel" && in.PricePolicy != "unified") {
		return out, models.ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := models.LockCatalogTx(tx); err != nil {
			return err
		}
		if id == "" {
			if in.Version != 0 {
				return models.ErrConflict
			}
			id = models.NewID()
			if err := tx.Table("published_models").Create(map[string]any{"id": id, "name": in.Name,
				"enabled":     in.Enabled,
				"template_id": LogicalTemplate,
				"sort_order":  in.Presentation.SortOrder}).Error; err != nil {
				return err
			}
		} else if err := updateLogicalIdentity(tx, id, in.Version, map[string]any{"name": in.Name,
			"enabled": in.Enabled, "version": in.Version + 1, "sort_order": in.Presentation.SortOrder}); err != nil {
			return err
		}
		out = LogicalModel{ID: id, Version: in.Version + 1, Name: in.Name, Enabled: in.Enabled,
			PricePolicy: in.PricePolicy, Routes: in.Routes, RoutingMode: in.RoutingMode,
			Presentation: in.Presentation, Overrides: in.Overrides}
		catalog, err := s.WithDB(tx).routeCatalog(ctx)
		if err != nil {
			return err
		}
		return out.saveRevision(tx, catalog)
	})
	return out, err
}

func updateLogicalIdentity(tx *gorm.DB, id string, version int64, values map[string]any) error {
	if !models.ValidID(id) || version < 1 {
		return models.ErrInvalid
	}
	var row models.Published
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row,
		"id=? AND template_id=? AND archived_at IS NULL", id, LogicalTemplate).Error
	if err != nil {
		return models.LookupError(err)
	}
	if row.Version != version {
		return models.ErrConflict
	}
	return tx.Model(&row).Updates(values).Error
}

func (s *Service) ArchiveLogical(ctx context.Context, id string, version int64) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := models.LockCatalogTx(tx); err != nil {
			return err
		}
		return updateLogicalIdentity(tx, id, version, map[string]any{"enabled": false,
			"archived_at": time.Now().UTC()})
	})
}

func (m *LogicalModel) prepare(c routeCatalog) error {
	slices.SortFunc(m.Routes, func(a, b LogicalRoute) int {
		if a.Priority != b.Priority {
			return cmp.Compare(b.Priority, a.Priority)
		}
		return strings.Compare(a.ChannelModelID, b.ChannelModelID)
	})
	seen := map[string]bool{}
	var specs []models.PublicModel
	voiceConnection := ""
	for i := range m.Routes {
		r := &m.Routes[i]
		d, ok := c.channels[r.ChannelModelID]
		if !ok || seen[r.ChannelModelID] || r.Priority < 0 || r.Priority > 1000 || r.Weight < 1 || r.Weight > 1000 {
			return models.ErrInvalid
		}
		seen[r.ChannelModelID] = true
		r.ModelID, r.Version = m.ID, m.Version
		if r.Enabled {
			if d.SupportsVoiceLibrary || d.SupportsVoiceCloning {
				if voiceConnection != "" && voiceConnection != d.ConnectionID {
					return models.ErrInvalid
				}
				voiceConnection = d.ConnectionID
			}
			specs = append(specs, d.PublicModel)
		}
	}
	if len(specs) == 0 {
		return models.ErrInvalid
	}
	model, err := mergeCapabilities(specs)
	if err != nil {
		return err
	}
	model, err = models.EffectiveModel(models.Template{PublicModel: model}, m.Overrides)
	if err != nil {
		return err
	}
	if model.Fields == nil {
		model.Fields = []models.Field{}
	}
	model.GatewayModelID = ""
	model.ID, model.Name, model.Selection, model.ChannelLabel = "", "", "logical", ""
	model.Revision, model.CanGenerate, model.Description = "", false, ""
	m.Revision = "cap-" + models.Fingerprint(model)
	model.ID, model.Name, model.Revision, model.CanGenerate = m.ID, m.Name, m.Revision, m.Enabled
	if m.Presentation.Icon != "" {
		model.Icon = m.Presentation.Icon
	}
	model.Description = m.Presentation.Description
	m.Model = model
	return m.verifyPublication(c)
}

func (out *LogicalModel) saveRevision(tx *gorm.DB, catalog routeCatalog) error {
	if err := out.prepare(catalog); err != nil {
		return err
	}
	if err := tx.Create(out).Error; err != nil {
		return err
	}
	return tx.Create(&out.Routes).Error
}

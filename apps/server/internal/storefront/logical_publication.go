package storefront

import (
	"context"
	"errors"
	"slices"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
)

var errExcessCoverage = errors.New("规格组合过多，请缩小前台模型范围")

type PublicationError struct{ Reason string }

func (e PublicationError) Error() string { return "logical_coverage: " + e.Reason }
func (e PublicationError) Unwrap() error { return models.ErrConflict }

func (m *LogicalModel) verifyPublication(c routeCatalog) error {
	if !m.Enabled {
		return nil
	}
	report, err := m.coverage(c, false)
	if err != nil {
		return PublicationError{err.Error()}
	}
	if report.gap != "" {
		return PublicationError{report.gap}
	}
	if !report.defaults {
		return PublicationError{"默认参数没有可结算的线路"}
	}
	if m.Model.Kind != "chat" {
		visible, _ := report.project(m.Model)
		for i, f := range visible.Fields {
			if len(f.Options) != len(m.Model.Fields[i].Options) {
				return PublicationError{"部分选项没有可用组合，请缩小范围（" + f.Key + "）"}
			}
		}
		m.Model.Variants = report.variants
	}
	return nil
}

// Emergency stop copies the last published contract, even if the underlying
// model was archived or its fields are no longer compatible.
func (s *Service) PauseLogical(ctx context.Context, id string, version int64) (LogicalModel, error) {
	var m LogicalModel
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := models.LockCatalogTx(tx); err != nil {
			return err
		}
		values := map[string]any{"enabled": false, "version": version + 1}
		if err := updateLogicalIdentity(tx, id, version, values); err != nil {
			return err
		}
		if err := tx.First(&m, "model_id=? AND version=?", id, version).Error; err != nil {
			return err
		}
		if err := tx.Where("model_id=? AND version=?", id, version).
			Order("priority DESC,channel_model_id").Find(&m.Routes).Error; err != nil {
			return err
		}
		m.Enabled, m.Model.CanGenerate = false, false
		m.Version++
		for i := range m.Routes {
			m.Routes[i].Version = m.Version
		}
		if err := tx.Create(&m).Error; err != nil {
			return err
		}
		return tx.Create(&m.Routes).Error
	})
	return m, err
}

func (s *Service) AdminLogicalModels(ctx context.Context) ([]LogicalModel, error) {
	rows, err := s.LogicalModels(ctx)
	if err != nil || len(rows) == 0 {
		return rows, err
	}
	c, err := s.routeCatalog(ctx)
	if err != nil {
		return nil, err
	}
	for i, m := range rows {
		if !m.Enabled {
			continue
		}
		report, e := m.coverage(c, true)
		switch {
		case e != nil:
			rows[i].AvailabilityError = e.Error()
		case report.gap != "":
			rows[i].AvailabilityError = report.gap
		case !report.defaults:
			rows[i].AvailabilityError = "默认规格暂不可用"
		}
	}
	return rows, nil
}

func (r coverageReport) project(model models.PublicModel) (models.PublicModel, bool) {
	if len(r.variants) == 0 {
		return model, false
	}
	model.Variants = r.variants
	model.MinImages, model.MaxImages = r.variants[0].Images, r.variants[0].Images
	model.MinVideos, model.MaxVideos = r.variants[0].Videos, r.variants[0].Videos
	for _, v := range r.variants {
		model.MinImages = min(model.MinImages, v.Images)
		model.MaxImages = max(model.MaxImages, v.Images)
		model.MinVideos = min(model.MinVideos, v.Videos)
		model.MaxVideos = max(model.MaxVideos, v.Videos)
	}
	model.Fields = slices.Clone(model.Fields)
	for i, f := range model.Fields {
		f.Default = r.fallback[f.Key]
		if f.Kind == "choices" {
			f.Options = slices.DeleteFunc(slices.Clone(f.Options), func(o models.Option) bool {
				return !slices.ContainsFunc(r.variants, func(v models.SelectionVariant) bool {
					allowed := v.Fields[f.Key].Allowed
					return len(allowed) == 0 || models.ContainsValue(allowed, o.Value)
				})
			})
		} else {
			f.Min, f.Max = r.rangeBounds(f)
		}
		model.Fields[i] = f
	}
	if model.Fields == nil {
		model.Fields = []models.Field{}
	}
	return model, true
}

func (r coverageReport) rangeBounds(f models.Field) (*float64, *float64) {
	lo, hi := *f.Max, *f.Min
	for _, v := range r.variants {
		bounds := v.Fields[f.Key]
		if bounds.Min == nil || bounds.Max == nil {
			return f.Min, f.Max
		}
		lo = min(lo, *bounds.Min)
		hi = max(hi, *bounds.Max)
	}
	return &lo, &hi
}

func (m LogicalModel) liveMedia(c routeCatalog) (models.PublicModel, bool) {
	report, err := m.coverage(c, true)
	if err != nil {
		return models.PublicModel{}, false
	}
	model, ok := report.project(m.Model)
	if !ok {
		return models.PublicModel{}, false
	}
	if len(model.ImageOperations) > 0 || model.SupportsVoiceCloning {
		sources := m.sources(c, true)
		model.ImageOperations = slices.DeleteFunc(slices.Clone(model.ImageOperations), func(op string) bool {
			return !supportsExtraAction(sources, op)
		})
		model.SupportsVoiceCloning = model.SupportsVoiceCloning && supportsExtraAction(sources, "voice_clone")
	}
	for _, src := range m.sources(c, true) {
		if !src.d.CanGenerate || src.price.TemplateRevision != src.revision {
			continue
		}
		for _, action := range append(slices.Clone(model.ImageOperations), "voice_clone") {
			if action == "voice_clone" && !model.SupportsVoiceCloning {
				continue
			}
			in := models.RouteIntent{Action: action}
			if src.price.coverageError(src.d, in) == "" {
				report.retail.add(src.price.selectedRule(src.d.Kind, in))
			}
		}
	}
	model.PriceTiers = report.retail.tiers
	return model, true
}

func (m LogicalModel) liveChatSource(c routeCatalog, r LogicalRoute, action string) bool {
	d := c.channels[r.ChannelModelID]
	owner, revision := m.priceOwner(d)
	return c.healthy(d) && routeExclusion(r, d, c.prices[owner], revision, models.RouteIntent{Action: action}) == ""
}

func (s *Service) publicationDependencies(ctx context.Context, connections bool) (map[string][]string, error) {
	var rows []struct{ ID, Name string }
	column := "r.channel_model_id"
	if connections {
		column = "d.connection_id"
	}
	err := s.DB.WithContext(ctx).Table("logical_model_routes r").
		Select("DISTINCT " + column + " AS id,p.name,p.id AS product").
		Joins("JOIN published_models p ON p.id=r.model_id AND p.version=r.version").
		Joins("JOIN published_models d ON d.id=r.channel_model_id").
		Where("r.enabled AND p.enabled AND p.archived_at IS NULL").
		Order("p.name,p.id").Scan(&rows).Error
	out := map[string][]string{}
	for _, r := range rows {
		out[r.ID] = append(out[r.ID], r.Name)
	}
	return out, err
}

// Operation and voice-clone prices cannot have field predicates.
func supportsExtraAction(sources []coverageSource, action string) bool {
	for _, s := range sources {
		if !s.d.CanGenerate || s.price.ID == "" || s.price.TemplateRevision != s.revision {
			continue
		}
		if action == "voice_clone" && !s.d.SupportsVoiceCloning {
			continue
		}
		if action != "voice_clone" && !slices.Contains(s.d.ImageOperations, action) {
			continue
		}
		if s.price.coverageError(s.d, models.RouteIntent{Action: action}) == "" {
			return true
		}
	}
	return false
}

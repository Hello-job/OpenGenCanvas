package credits

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

// Plugins provide display estimates only. The server selects a registered
// implementation from the resolved channel and tariff, never from a draft.
type estimatePlugin interface {
	id() string
	supports(kind, upstream string, rule *Rule) bool
	defaults() json.RawMessage
	valid(json.RawMessage) bool
	project(string, models.PublicModel, map[string]any, int) usageProjection
	estimate(json.RawMessage, quotePrice, EstimateInput, int, Estimate) string
}

var estimatePlugins = []estimatePlugin{gptImage26Plugin{}}

func matchEstimatePlugin(kind, upstream string, rule *Rule) estimatePlugin {
	for _, plugin := range estimatePlugins {
		if plugin.supports(kind, upstream, rule) {
			return plugin
		}
	}
	return nil
}

type usageProjection func(metering.Facts) metering.Facts

func projectUsage(upstream string, model models.PublicModel, r *Rule, params map[string]any, refs int) usageProjection {
	if p := matchEstimatePlugin(model.Kind, upstream, r); p != nil {
		return p.project(upstream, model, params, refs)
	}
	return nil
}

func (m PriceModel) estimatePlugin() estimatePlugin {
	if m.Provider == "logical" || m.Price == nil || m.Price.TemplateRevision != m.Model.Revision {
		return nil
	}
	for i := range m.Price.Rules {
		if p := matchEstimatePlugin(m.Model.Kind, m.UpstreamModel, &m.Price.Rules[i]); p != nil {
			return p
		}
	}
	return nil
}

type EstimatePluginSetting struct {
	ID      string          `json:"id"`
	Version int64           `json:"version"`
	Enabled bool            `json:"enabled"`
	Config  json.RawMessage `json:"config"`
}

type EstimatePluginUpdate struct {
	TemplateRevision string          `json:"templateRevision"`
	PriceVersion     int64           `json:"priceVersion"`
	ID               string          `json:"id"`
	Version          *int64          `json:"version"`
	Enabled          *bool           `json:"enabled"`
	Config           json.RawMessage `json:"config"`
}

func loadEstimatePlugin(tx *gorm.DB, model string, plugin estimatePlugin) (EstimatePluginSetting, error) {
	out := EstimatePluginSetting{ID: plugin.id()}
	err := tx.Raw(`SELECT version, enabled, config FROM model_estimate_plugin_revisions
		WHERE model_id=? AND plugin_id=? ORDER BY version DESC LIMIT 1`, model, out.ID).
		Row().Scan(&out.Version, &out.Enabled, &out.Config)
	if errors.Is(err, sql.ErrNoRows) {
		out.Enabled, out.Config = true, plugin.defaults()
		return out, nil
	}
	return out, err
}

func applyEstimatePlugin(tx *gorm.DB, q quotePrice, in EstimateInput, refs int, out *Estimate) error {
	p := matchEstimatePlugin(q.media.Model.Kind, q.media.UpstreamModel, q.rule)
	if p == nil {
		return nil
	}
	// Logical models can route two requests to different channel models.
	model := in.Input.ModelID
	if q.channelID != nil {
		model = *q.channelID
	}
	setting, err := loadEstimatePlugin(tx, model, p)
	if err != nil {
		return err
	}
	if setting.Enabled {
		out.ImageTierEstimate = p.estimate(setting.Config, q, in, refs, *out)
	}
	return nil
}

func (s *Service) UpdateEstimatePlugin(
	ctx context.Context, actor, model string, in EstimatePluginUpdate,
) (EstimatePluginSetting, error) {
	var out EstimatePluginSetting
	if !validID(model) || in.Version == nil || *in.Version < 0 || in.Enabled == nil || in.PriceVersion < 1 {
		return out, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		// Serialize first writes too, even when the plugin only has defaults.
		var row models.Published
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			First(&row, "id=? AND archived_at IS NULL", model).Error; err != nil {
			return models.LookupError(err)
		}
		def, err := definition(tx, s.Models, model)
		if err != nil {
			return err
		}
		var item PriceModel
		item.Model, item.Provider, item.UpstreamModel = def.PublicModel, def.Provider, def.UpstreamModel
		locked := tx.Clauses(clause.Locking{Strength: "SHARE"}).Session(&gorm.Session{})
		if err := item.readPublishedPrice(locked); err != nil {
			return err
		}
		if in.TemplateRevision != def.Revision || item.Version != in.PriceVersion {
			return ErrConflict
		}
		p := item.estimatePlugin()
		if p == nil || p.id() != in.ID || !p.valid(in.Config) {
			return ErrInvalid
		}
		current, err := loadEstimatePlugin(tx, model, p)
		if err != nil {
			return err
		}
		if current.Version != *in.Version {
			return ErrConflict
		}
		out = EstimatePluginSetting{ID: p.id(), Version: current.Version + 1, Enabled: *in.Enabled, Config: in.Config}
		return tx.Exec(`INSERT INTO model_estimate_plugin_revisions
			(model_id,plugin_id,version,enabled,config,created_by) VALUES (?,?,?,?,?::jsonb,?)`,
			model, out.ID, out.Version, out.Enabled, string(out.Config), actor).Error
	})
	return out, err
}

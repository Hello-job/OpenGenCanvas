package gateway

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/access"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

// Missing or empty procurement means unknown spend. A sales rule never supplies a channel cost.
type ProcurementTier struct {
	Program *metering.Program `json:"program,omitempty"`
	Action  string            `json:"action"`
	When    map[string]any    `json:"when"`
	Unit    string            `json:"unit"`
	Cost    SupplierRates     `json:"cost"`
	Items   []PurchaseItem    `json:"items,omitempty"`
}
type ProcurementInput struct {
	Version          int64             `json:"version"`
	TemplateRevision string            `json:"templateRevision"`
	Tiers            []ProcurementTier `json:"tiers" gorm:"serializer:json;type:jsonb"`
}
type Procurement struct {
	ProcurementInput
	ID        string    `json:"id" gorm:"primaryKey"`
	ModelID   string    `json:"modelId"`
	CreatedBy string    `json:"createdBy"`
	CreatedAt time.Time `json:"createdAt"`
}

func (Procurement) TableName() string { return "channel_cost_revisions" }

type PurchaseItem struct {
	Name             string `json:"name"`
	Meter            string `json:"meter"`
	Included         int64  `json:"included,omitempty"`
	MinOutputSeconds int64  `json:"minOutputSeconds,omitempty"`
	CostRate         string `json:"costRate"`
	Currency         string `json:"currency"`
}

var ErrProgram = errors.New("invalid_meter_program")

func (p Procurement) Validate(m models.PricingDefinition) error {
	if p.Tiers == nil || len(p.Tiers) > 64 || m.Provider == "logical" {
		return models.ErrInvalid
	}
	if m.Revision != p.TemplateRevision {
		return models.ErrConflict
	}
	fields := make(map[string]models.Field, len(m.Fields))
	for _, f := range m.Fields {
		fields[f.Key] = f
	}
	for i, t := range p.Tiers {
		if t.When == nil || !ValidScope(m.PublicModel, fields, t.Action, t.When) {
			return models.ErrInvalid
		}
		for _, prev := range p.Tiers[:i] {
			if prev.Action == t.Action && Overlap(prev.When, t.When) {
				return models.ErrInvalid
			}
		}
		if err := t.validateRates(m, fields); err != nil {
			return err
		}
	}
	return nil
}

func (t ProcurementTier) validateRates(m models.PricingDefinition, fields map[string]models.Field) error {
	if t.Program != nil || t.Unit == "expression" {
		if t.Program == nil || t.Unit != "expression" || t.Program.Validate(ProgramSchema(m)) != nil ||
			t.Program.Estimate != "" || t.Program.Hold != "" || len(t.Items) > 0 ||
			(t.Cost.Currency != "CNY" && t.Cost.Currency != "USD") ||
			t.Cost != (SupplierRates{Currency: t.Cost.Currency}) {
			return ErrProgram
		}
		return nil
	}
	if !ValidMeterUnit(m.PublicModel, fields, t.Action, t.Unit) || t.Unit == "token" &&
		!m.ReportsTokens() || !t.Cost.Valid(t.Unit) || len(t.Items) > 32 {
		return models.ErrInvalid
	}
	if t.Cost.ReferenceImage != "" && (m.Kind != "image" || m.MaxImages < 1 || t.Action != "generation") {
		return models.ErrInvalid
	}
	for _, item := range t.Items {
		if strings.TrimSpace(item.Name) == "" || utf8.RuneCountInString(item.Name) > 80 ||
			!ValidChargeMeter(m.PublicModel, fields, t.Action, item.Meter) ||
			!ValidThresholds(item.Meter, item.Included, item.MinOutputSeconds, m.PublicModel, fields) ||
			item.Currency != t.Cost.Currency || CostValue(item.CostRate) == nil {
			return models.ErrInvalid
		}
	}
	return nil
}

func PinnedProcurement(tx *gorm.DB, id, modelID string) (Procurement, error) {
	var p Procurement
	err := tx.Where("id=? AND model_id=?", id, modelID).Take(&p).Error
	return p, err
}
func (s *Service) PublishProcurement(ctx context.Context, actor, id string, in ProcurementInput) (Procurement, error) {
	p := Procurement{ProcurementInput: in, ID: models.NewID(), ModelID: id, CreatedBy: actor}
	if !models.ValidID(id) || in.Version < 0 {
		return p, models.ErrInvalid
	}
	err := s.Models.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := access.Admin(tx, actor); err != nil {
			return err
		}
		var row models.Published
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("id=? AND connection_id IS NOT NULL AND archived_at IS NULL", id).Take(&row).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				return models.ErrInvalid
			}
			return err
		}
		def, err := s.Models.WithDB(tx).ChannelDefinition(ctx, id)
		if err != nil {
			return err
		}
		return publishProcurementTx(tx, def, &p)
	})
	return p, err
}

func publishProcurementTx(tx *gorm.DB, def models.PricingDefinition, p *Procurement) error {
	if err := p.Validate(def); err != nil {
		return err
	}
	latest, err := CurrentProcurement(tx, def.ID)
	if err != nil {
		return err
	}
	if p.Version != latest.Version {
		return models.ErrConflict
	}
	p.Version++
	return tx.Create(p).Error
}

func (s *Service) ReadProcurement(ctx context.Context, actor, id string, version int64) (Procurement, error) {
	var p Procurement
	if !models.ValidID(id) || version < 1 {
		return p, models.ErrInvalid
	}
	tx := s.Models.DB.WithContext(ctx)
	if err := access.Admin(tx, actor); err != nil {
		return p, err
	}
	err := tx.Where("model_id=? AND version=?", id, version).Take(&p).Error
	if err == gorm.ErrRecordNotFound {
		return p, models.ErrInvalid
	}
	return p, err
}

func CurrentProcurement(tx *gorm.DB, id string) (Procurement, error) {
	var p Procurement
	err := tx.Where("model_id=?", id).Order("version DESC").Limit(1).Find(&p).Error
	return p, err
}

func allProcurement(tx *gorm.DB) (map[string]*Procurement, error) {
	var rows []Procurement
	err := tx.Select("DISTINCT ON (model_id) *").Order("model_id,version DESC").Find(&rows).Error
	result := map[string]*Procurement{}
	for i := range rows {
		result[rows[i].ModelID] = &rows[i]
	}
	return result, err
}

// ProcurementIDs pins the current channel costs in a route selection without
// reading tier payloads for every candidate.
func ProcurementIDs(tx *gorm.DB, ids []string) (map[string]string, error) {
	query := tx.Model(&Procurement{})
	if len(ids) > 0 {
		query = query.Where("model_id IN ?", ids)
	}
	var rows []struct{ ModelID, ID string }
	if err := query.Select("DISTINCT ON (model_id) model_id,id").
		Order("model_id,version DESC").Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := make(map[string]string, len(rows))
	for _, row := range rows {
		out[row.ModelID] = row.ID
	}
	return out, nil
}

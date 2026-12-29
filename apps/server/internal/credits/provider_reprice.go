package credits

import (
	"context"
	"errors"
	"slices"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/models"
)

type ConnectionPricePlan struct {
	ConnectionVersion int64                `json:"connectionVersion"`
	Policy            CostPolicy           `json:"policy"`
	Models            []ConnectionCostPlan `json:"models"`
}

type ConnectionCostPlan struct {
	Model            string     `json:"modelId"`
	Version          int64      `json:"version"`
	TemplateRevision string     `json:"templateRevision"`
	MarkupPercent    *string    `json:"markupPercent,omitempty"`
	Tiers            []CostTier `json:"tiers,omitempty"`
}

// RepriceConnection can initialize an unpriced binding. For published prices,
// it recomputes sale rates from stored costs and preserves all installed tiers.
func (s *Service) RepriceConnection(
	ctx context.Context, actor, id string, in ConnectionPricePlan, publish bool,
) ([]PlannedPrice, error) {
	ids, err := repriceIDs(id, in)
	if err != nil {
		return nil, err
	}
	out := []PlannedPrice{}
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		if err := resolveCostPolicy(tx, &in.Policy); err != nil {
			return err
		}
		if err := lockRepriceModels(tx, id, in.ConnectionVersion, ids); err != nil {
			return err
		}
		defs, err := s.Models.WithDB(tx).PricingDefinitions(ctx)
		if err != nil {
			return err
		}
		for _, plan := range in.Models {
			rules, err := repriceModel(tx, defs, plan, in.Policy)
			if err != nil {
				return err
			}
			out = append(out, PlannedPrice{Key: plan.Model, Rules: rules})
		}
		if publish {
			return publishReprice(tx, actor, in.Models, out)
		}
		return nil
	})
	return out, err
}

func repriceIDs(id string, in ConnectionPricePlan) ([]string, error) {
	if !validID(id) || in.ConnectionVersion < 1 || len(in.Models) < 1 || len(in.Models) > 50 {
		return nil, ErrInvalid
	}
	ids := make([]string, 0, len(in.Models))
	seen := make(map[string]bool, len(in.Models))
	for _, m := range in.Models {
		if !validID(m.Model) || m.Version < 0 || seen[m.Model] || len(m.Tiers) > 64 {
			return nil, ErrInvalid
		}
		seen[m.Model] = true
		ids = append(ids, m.Model)
	}
	slices.Sort(ids)
	return ids, nil
}

func lockRepriceModels(tx *gorm.DB, id string, version int64, ids []string) error {
	lock := clause.Locking{Strength: "SHARE"}
	var conn models.Connection
	if err := tx.Select("id", "version").Clauses(lock).First(&conn, "id=?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrConflict
		}
		return err
	}
	if conn.Version != version {
		return ErrConflict
	}
	var rows []models.Published
	err := tx.Select("id").Clauses(lock).Where(
		"id IN ? AND connection_id=? AND archived_at IS NULL", ids, id,
	).Order("id").Find(&rows).Error
	if err != nil {
		return err
	}
	if len(rows) != len(ids) {
		return ErrConflict
	}
	return nil
}

func repriceModel(
	tx *gorm.DB, defs []models.PricingDefinition, plan ConnectionCostPlan, policy CostPolicy,
) ([]Rule, error) {
	index := slices.IndexFunc(defs, func(d models.PricingDefinition) bool { return d.ID == plan.Model })
	if index < 0 || defs[index].Revision != plan.TemplateRevision {
		return nil, ErrConflict
	}
	def := defs[index]
	current, err := activeSalePrice(tx, plan.Model, plan.Version)
	if err != nil {
		return nil, err
	}
	if current == nil {
		return buildCostRules(def, plan.Tiers, policy, plan.MarkupPercent)
	}
	if current.TemplateRevision != def.Revision || len(plan.Tiers) > 0 {
		return nil, ErrConflict
	}
	for i, rule := range current.Rules {
		current.Rules[i], err = repriceStoredRule(rule, policy, plan.MarkupPercent)
		if err != nil {
			return nil, err
		}
	}
	return current.Rules, validateModelPrices(def, current.Rules)
}

func repriceStoredRule(rule Rule, policy CostPolicy, override *string) (Rule, error) {
	if rule.Free || rule.CostUnit != "" {
		return rule, nil
	}
	if len(rule.Items) > 0 && rule.GlobalVersion == 0 {
		return rule, nil
	}
	if policy.GlobalVersion != 0 && override == nil {
		return applyGlobalRule(rule, policy)
	}
	c, err := convertPolicy(policy, override)
	if err != nil {
		return rule, err
	}
	if rule.GlobalVersion != 0 {
		for i := range rule.Items {
			rule.Items[i].SaleRate = ""
			rule.Items[i].SaleMoney = nil
			rule.Items[i].FixedCredits = false
		}
		rule.Items, err = markupCostItems(rule.Items, c)
		if err != nil {
			return rule, err
		}
	}
	rule.GlobalVersion = 0
	return saleRule(rule, c)
}

func activeSalePrice(tx *gorm.DB, modelID string, version int64) (*Price, error) {
	// Restoring an unpriced binding clears the active revision but keeps
	// the monotonically increasing book version and immutable price history.
	var item PriceModel
	item.Model.ID = modelID
	if err := item.readPublishedPrice(tx); err != nil {
		return nil, err
	}
	if item.Version != version {
		return nil, ErrConflict
	}
	return item.Price, nil
}

func publishReprice(tx *gorm.DB, actor string, plan []ConnectionCostPlan, values []PlannedPrice) error {
	models := make(map[string]PriceInput, len(plan))
	ids := make([]string, 0, len(plan))
	for i, m := range plan {
		models[m.Model] = PriceInput{Version: m.Version, TemplateRevision: m.TemplateRevision, Rules: values[i].Rules}
		ids = append(ids, m.Model)
	}
	slices.Sort(ids)
	for _, id := range ids {
		if _, err := publishPriceTx(tx, actor, id, models[id]); err != nil {
			return err
		}
	}
	return nil
}

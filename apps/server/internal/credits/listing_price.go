package credits

import (
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
)

func (in ListingChange) retailRules(tx *gorm.DB, d models.PricingDefinition, actor string) ([]Rule, error) {
	cost, err := gateway.CurrentProcurement(tx, d.ID)
	if err != nil {
		return nil, err
	}
	if cost.Version != in.CostVersion {
		return nil, ErrConflict
	}
	if (in.Markup != nil) != (in.Strategy == "markup") || (in.Rules != nil) != (in.Strategy == "manual") {
		return nil, ErrInvalid
	}
	var rules []Rule
	switch in.Strategy {
	case "existing":
		return in.existingRules(tx, d)
	case "global", "markup":
		rules, err = in.markupRules(tx, d, cost)
	case "manual":
		rules = in.Rules
		err = validateManualRules(d, rules)
	default:
		return nil, ErrInvalid
	}
	if err != nil {
		return nil, err
	}
	price, err := publishPriceTx(tx, actor, d.ID, PriceInput{Version: in.PriceVersion,
		TemplateRevision: d.Revision, Rules: rules})
	return price.Rules, err
}

func (in ListingChange) existingRules(tx *gorm.DB, d models.PricingDefinition) ([]Rule, error) {
	var book Book
	err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Where("model_id=?", d.ID).Limit(1).Find(&book).Error
	if err != nil {
		return nil, err
	}
	if book.Version != in.PriceVersion || book.RevisionID == nil {
		return nil, ErrConflict
	}
	var item PriceModel
	item.Model = d.PublicModel
	if err := item.readPublishedPrice(tx); err != nil {
		return nil, err
	}
	if item.Price == nil || item.Price.TemplateRevision != d.Revision {
		return nil, ErrConflict
	}
	return item.Price.Rules, nil
}

func (in ListingChange) markupRules(tx *gorm.DB, d models.PricingDefinition, cost gateway.Procurement) ([]Rule, error) {
	if in.PolicyVersion < 1 {
		return nil, ErrInvalid
	}
	policy := CostPolicy{GlobalVersion: in.PolicyVersion}
	if err := resolveCostPolicy(tx, &policy); err != nil {
		return nil, err
	}
	if len(cost.Tiers) == 0 || cost.TemplateRevision != d.Revision {
		return nil, ErrCostMissing
	}
	tiers := make([]CostTier, 0, len(cost.Tiers))
	for _, t := range cost.Tiers {
		// A receipt formula needs a reviewed hold/upper bound. Never
		// infer one from supplier spend or silently treat it as free.
		if t.Program != nil || t.Unit == "token" && d.Kind != "chat" {
			return nil, ErrMetered
		}
		tiers = append(tiers, CostTier{Action: t.Action, When: t.When, Unit: t.Unit,
			Cost: t.Cost, Items: purchaseItems(t.Items)})
	}
	return buildCostRules(d, tiers, policy, in.Markup)
}

func validateManualRules(d models.PricingDefinition, rules []Rule) error {
	for _, rule := range rules {
		if rule.Cost != nil || rule.CostUnit != "" || rule.GlobalVersion != 0 || rule.Settlement != "" ||
			rule.Action == "" || rule.Estimate != nil || rule.BillMinorPerUSD != "" ||
			rule.AutoExtras || rule.Sale != nil {
			return ErrInvalid
		}
		for _, item := range rule.Items {
			if item.CostRate != "" || item.Currency != "" || item.SaleMoney != nil {
				return ErrInvalid
			}
		}
		if rule.Unit == "token" && d.Kind != "chat" && rule.Reserve == "" {
			return ErrMetered
		}
	}
	return validateModelPrices(d, rules)
}

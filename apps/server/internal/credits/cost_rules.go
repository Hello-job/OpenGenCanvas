package credits

import "opengencanvas.local/server/internal/models"

type PlannedPrice struct {
	Key   string `json:"key"`
	Rules []Rule `json:"rules"`
}

func buildCostRules(
	def models.PricingDefinition, tiers []CostTier, policy CostPolicy, override *string,
) ([]Rule, error) {
	rules := make([]Rule, 0, len(tiers))
	for _, tier := range tiers {
		rule := Rule{
			Action: tier.Action, When: tier.When, Unit: tier.Unit, Cost: &tier.Cost, Items: tier.Items,
			Estimate: tier.Estimate, Settlement: tier.Settlement, Reserve: tier.Reserve,
		}
		if tier.Independent != nil {
			if tier.Unit == "" {
				return nil, ErrInvalid
			}
			rule.CostUnit, rule.Unit = tier.Unit, tier.Independent.Unit
			rule.Rate, rule.Tokens = tier.Independent.Rate, tier.Independent.Tokens
			rules = append(rules, rule)
			continue
		}
		if override == nil && policy.GlobalVersion != 0 {
			sale, err := applyGlobalRule(rule, policy)
			if err != nil {
				return nil, err
			}
			rules = append(rules, sale)
			continue
		}
		c, err := convertPolicy(policy, override)
		if err != nil {
			return nil, err
		}
		rule.Items, err = markupCostItems(tier.Items, c)
		if err != nil {
			return nil, err
		}
		sale, err := saleRule(rule, c)
		if err != nil {
			return nil, err
		}
		rules = append(rules, sale)
	}
	return rules, validateModelPrices(def, rules)
}

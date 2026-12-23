package credits

import (
	"math/big"
	"reflect"
)

// A fixed media order has a single known delivery price. A metered order must
// also dominate component by component, even when its reservation is smaller.
func replacementPrice(c ExecutionCharge, frozen *PriceSnapshot, next PriceSnapshot,
	sample QuoteInput, refs int) (*int64, error) {
	before := selectPriceRule(*frozen.Price, sample.Parameters, c.Action)
	after := selectPriceRule(*next.Price, sample.Parameters, c.Action)
	if before == nil || after == nil ||
		before.Program != nil || after.Program != nil || before.Settlement != "" || after.Settlement != "" {
		return nil, ErrPricing
	}
	if c.Action == "generation" &&
		videoPricingAction(next.Price, c.Action, next.Channel.ReferenceVideoMS != nil) != c.Action {
		return nil, ErrPricing
	}
	in := ExecutionInput{Kind: c.Kind, InputLimit: frozen.InputLimit, OutputLimit: frozen.OutputLimit,
		BudgetCalls: frozen.BudgetCalls}
	updated := *frozen
	sales, err := frozen.Sales.forReplacement(next.Price.ModelID)
	if err != nil {
		return nil, err
	}
	updated.Sales = sales
	if c.IsBudget && !compatibleCalls(*frozen, updated, in, *frozen.Price, *next.Price) {
		return nil, ErrPricing
	}
	if (before.Unit == "token" || after.Unit == "token") && !cheaperTokens(*frozen, updated, before, after) {
		return nil, ErrPricing
	}
	unchanged := reflect.DeepEqual(saleTerms(before), saleTerms(after))
	if c.IsBudget {
		unchanged = unchanged && sameBudgetRules(*frozen.Price, *next.Price)
	}
	unchanged = unchanged && reflect.DeepEqual(frozen.Sales, updated.Sales)
	frozen.Sales = updated.Sales
	frozen.Price, frozen.Channel = next.Price, next.Channel
	if unchanged {
		return c.Amount, nil
	}
	if frozen.LegacyMilli || frozen.WholeCredits || c.Amount == nil || (c.IsBudget && in.BudgetCalls == 0) {
		return nil, ErrPricing
	}
	if ms := next.Channel.ReferenceVideoMS; ms != nil && *ms == 0 && after.needsReferenceSeconds() {
		return nil, ErrPricing
	}
	extra, _, err := itemTotals(after.Items, sample, refs)
	if err != nil {
		return nil, ErrPricing
	}
	if err := frozen.freezeItemSales(after, sample, refs); err != nil {
		return nil, err
	}
	frozen.AutoExtras = after.automaticExtras()
	frozen.AdditionalSale = extra
	frozen.Tokens, frozen.TokenSale = after.Tokens, after.Sale
	n, err := replacementAmount(*frozen, in, *after, sample, refs)
	if c.RunLimit != nil {
		n = min(n, *c.RunLimit)
	}
	if err != nil || n > *c.Amount {
		return nil, ErrPricing
	}
	return &n, nil
}

func replacementAmount(frozen PriceSnapshot, in ExecutionInput, rule Rule, sample QuoteInput, refs int) (int64, error) {
	if in.BudgetCalls > 0 {
		return groupedBudget(frozen, in, rule)
	}
	var base int64
	var err error
	if rule.Unit == "token" {
		if !mediaCharge(in.Kind) {
			return groupedCeiling(frozen, in, rule)
		}
		base, _, err = meteredReservation(in, *frozen.Price, rule)
		if mediaCharge(in.Kind) {
			base, err = addCharge(base, frozen.AdditionalSale, err)
		}
	} else {
		var quantity int64
		base, _, quantity, err = standardPriceAmount(&rule, sample, refs)
		if err == nil {
			return groupedFixed(frozen, &rule, base, quantity, refs)
		}
	}
	if err != nil {
		return 0, err
	}
	return groupedWithExtras(frozen, &rule, base, frozen.AdditionalSale)
}

func sameBudgetRules(a, b Price) bool {
	if len(a.Rules) != len(b.Rules) {
		return false
	}
	for i := range a.Rules {
		if !reflect.DeepEqual(saleTerms(&a.Rules[i]), saleTerms(&b.Rules[i])) {
			return false
		}
	}
	return true
}

func compatibleCalls(f, updated PriceSnapshot, in ExecutionInput, a, b Price) bool {
	if sameBudgetRules(a, b) && reflect.DeepEqual(f.Sales, updated.Sales) {
		return true
	}
	for _, action := range []string{"inference", "compaction"} {
		old, next := selectPriceRule(a, nil, action), selectPriceRule(b, nil, action)
		if old == nil && next == nil {
			continue
		}
		if old == nil || next == nil ||
			old.Program != nil || next.Program != nil || old.Settlement != "" || next.Settlement != "" {
			return false
		}
		if old.Unit == "token" || next.Unit == "token" {
			if !cheaperTokens(f, updated, old, next) {
				return false
			}
		} else {
			first, e := groupedCeiling(f, in, *old)
			second, err := groupedCeiling(updated, in, *next)
			if e != nil || err != nil || second > first {
				return false
			}
		}
	}
	return true
}

func cheaperTokens(f, updated PriceSnapshot, a, b *Rule) bool {
	oldFactor, e := saleFactor(f, a)
	newFactor, err := saleFactor(updated, b)
	if e != nil || err != nil {
		return false
	}
	if a.Unit != "token" || b.Unit != "token" || !compatibleExtras(f, updated, a, b) {
		return false
	}
	old, ok := exactRates(a)
	next, valid := exactRates(b)
	if !ok || !valid {
		return false
	}
	for i := range old {
		if next[i].Mul(next[i], newFactor).Cmp(old[i].Mul(old[i], oldFactor)) > 0 {
			return false
		}
	}
	return true
}

// Compare exact currency prices, including cached-input and per-token basis.
// Comparing compiled rounded rates can incorrectly accept a more expensive line.
func exactRates(rule *Rule) (rates [3]*big.Rat, ok bool) {
	if rule.Tokens == nil {
		return rates, false
	}
	if rule.Sale == nil {
		a, b, c, valid := rule.Tokens.rates()
		return [3]*big.Rat{big.NewRat(a, tokensPerRate), big.NewRat(b, tokensPerRate),
			big.NewRat(c, tokensPerRate)}, valid
	}
	factor, err := rule.Sale.minorMultiplier()
	if err != nil {
		return rates, false
	}
	zero, one := int64(0), int64(1)
	for i, u := range []TokenUsage{
		{Input: &one, Output: &zero, CachedInput: &zero},
		{Input: &zero, Output: &one, CachedInput: &zero},
		{Input: &one, Output: &zero, CachedInput: &one},
	} {
		value, err := tokenCurrencyCost(rule.Sale.Rates, u)
		if err != nil {
			return rates, false
		}
		rates[i] = value.Mul(value, factor)
	}
	return rates, true
}

func compatibleExtras(f, updated PriceSnapshot, a, b *Rule) bool {
	old, next := saleTerms(a).Items, saleTerms(b).Items
	if len(next) == 0 {
		return true
	}
	if len(old) != len(next) {
		return false
	}
	for i, item := range old {
		other := next[i]
		if item.Meter != other.Meter || item.Included != other.Included ||
			item.MinOutputSeconds != other.MinOutputSeconds {
			return false
		}
		x, err := item.retailUnit(f, a)
		if err != nil {
			return false
		}
		y, err := other.retailUnit(updated, b)
		if err != nil || y.Cmp(x) > 0 {
			return false
		}
	}
	return true
}

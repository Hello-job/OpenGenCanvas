package credits

// Both the wire request and the reservation use the frozen chat limits.
// A cache hit can cost more or less than ordinary input.
func callCeiling(in ExecutionInput, rule Rule) (int64, error) {
	if rule.Program != nil {
		f := freezeProgram(rule.Program, QuoteInput{}, 0)
		if rule.Program.Metered() {
			return expressionReserve(rule, f)
		}
		return expressionAmount(f.Final(nil))
	}
	extra, _, err := itemTotals(rule.Items, QuoteInput{}, 0)
	if err != nil {
		return 0, err
	}
	if rule.Unit != "token" {
		base, err := fixedPriceAmount(&rule, 1, 0)
		return addCharge(base, extra, err)
	}
	if rule.Tokens == nil || in.InputLimit <= 0 || in.OutputLimit <= 0 {
		return 0, ErrPricing
	}
	zero := int64(0)
	u := TokenUsage{Input: &in.InputLimit, Output: &in.OutputLimit, CachedInput: &zero}
	ordinary, err := tokenSaleAmount(*rule.Tokens, rule.Sale, u)
	if err != nil {
		return 0, err
	}
	u.CachedInput = u.Input
	cached, err := tokenSaleAmount(*rule.Tokens, rule.Sale, u)
	return addCharge(max(ordinary, cached), extra, err)
}

func meteredReservation(in ExecutionInput, price Price, selected Rule) (int64, int64, error) {
	if mediaCharge(in.Kind) {
		n, err := amount(selected.Reserve, false)
		if err != nil || n <= 0 {
			return 0, 0, ErrPricing
		}
		return n, 1, nil
	}
	n, err := callCeiling(in, selected)
	if in.BudgetCalls == 0 || err != nil {
		return n, 1, err
	}
	for _, rule := range price.Rules {
		if rule.Action != "compaction" && rule.Action != "inference" {
			continue
		}
		rate, err := callCeiling(in, rule)
		if err != nil {
			return 0, 0, err
		}
		n = max(n, rate)
	}
	calls := int64(in.BudgetCalls)
	if calls > MaxAmount/max(n, 1) {
		return 0, 0, ErrPricing
	}
	return n * calls, calls, nil
}

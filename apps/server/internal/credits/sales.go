package credits

import (
	"math/big"
	"slices"
	"strconv"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/sales"
)

const Scale = 1_000_000

type SalesTerms struct {
	EffectiveBPS       int64                 `json:"effectiveBps,omitempty"`
	PlatformBPS        int64                 `json:"platformBps,omitempty"`
	PlatformVersion    int64                 `json:"platformVersion,omitempty"`
	PricingModelID     string                `json:"pricingModelId,omitempty"`
	Alternatives       map[string]SalesTerms `json:"alternatives,omitempty"`
	ModelMultiplierBPS int64                 `json:"modelMultiplierBps,omitempty"`
	Name               string                `json:"name"`
	ID                 string                `json:"id"`
	Version            int64                 `json:"version"`
	Restricted         bool                  `json:"restricted,omitempty"`
	Channels           []string              `json:"channels,omitempty"`
	MultiplierBPS      int64                 `json:"multiplierBps"`
	PointsPerCNY       string                `json:"pointsPerCny,omitempty"`
	PointsPerUSD       string                `json:"pointsPerUsd,omitempty"`
}

// Both inputs are bounded by the sales validation. Apply the reference rounding
// at each composition, including the platform multiplier.
func combineBPS(a, b int64) int64 {
	if b == 0 {
		return a
	}
	return (a*b + 9999) / 10000
}
func terms(g *sales.Group, model string) *SalesTerms {
	x := g.Rates(model)
	platform := g.Platform.Models[model]
	if platform == 0 {
		platform = g.Platform.MultiplierBPS
	}
	if platform == 0 {
		platform = 10000
	}
	return &SalesTerms{Name: g.Name, ID: g.ID, Version: g.Version, Restricted: !g.AllChannels, Channels: g.Channels,
		MultiplierBPS: g.MultiplierBPS, ModelMultiplierBPS: x.MultiplierBPS, PointsPerCNY: x.PointsPerCNY,
		PointsPerUSD: x.PointsPerUSD, PlatformBPS: platform, PlatformVersion: g.Platform.Version, PricingModelID: model,
		EffectiveBPS: combineBPS(combineBPS(g.MultiplierBPS, x.MultiplierBPS), platform)}
}
func currentGroup(tx *gorm.DB, actor, channel string, prior *SalesTerms) (*sales.Group, error) {
	if err := sales.Lock(tx, false); err != nil {
		return nil, err
	}
	g, err := sales.ForUser(tx, actor)
	if err != nil {
		return nil, err
	}
	if !g.AllChannels || (prior != nil && prior.Restricted) {
		var connection string
		if validID(channel) {
			if err := tx.Table("published_models").Select("connection_id").Where("id=?", channel).
				Scan(&connection).Error; err != nil {
				return nil, err
			}
		}
		revoked := prior != nil && prior.Restricted && !slices.Contains(prior.Channels, connection)
		if connection == "" || !g.Allows(connection) || revoked {
			return nil, ErrForbidden
		}
	}
	return g, nil
}
func freezeSales(tx *gorm.DB, f *PriceSnapshot, actor, model string) error {
	channel, owner := model, model
	if f.Channel != nil {
		channel = f.Channel.Route.ChannelModelID
	}
	if f.Price != nil && f.Price.ModelID != "" {
		owner = f.Price.ModelID
	}
	g, err := currentGroup(tx, actor, channel, nil)
	if err != nil {
		return err
	}
	f.Sales = terms(g, owner)
	if channel == model {
		return nil
	}
	// Capture only this publication's possible price owners. Membership changes
	// may revoke access on retry but must never reprice an accepted request.
	var ids []string
	if err := tx.Table("logical_model_routes r").
		Joins("JOIN published_models m ON m.id=r.model_id AND m.version=r.version").
		Where("r.model_id=? AND r.enabled", model).Pluck("r.channel_model_id", &ids).Error; err != nil {
		return err
	}
	table := map[string]SalesTerms{}
	for _, id := range append(ids, model) {
		t := terms(g, id)
		t.Channels = nil
		table[id] = *t
	}
	f.Sales.Alternatives = table
	return nil
}
func (t *SalesTerms) forReplacement(owner string) (*SalesTerms, error) {
	if t == nil || t.EffectiveBPS == 0 || owner == t.PricingModelID {
		return t, nil
	}
	candidate, ok := t.Alternatives[owner]
	if !ok {
		return nil, ErrPricing
	}
	candidate.Alternatives, candidate.Channels = t.Alternatives, t.Channels
	return &candidate, nil
}
func (t *SalesTerms) multiplier() *big.Rat {
	if t == nil {
		return big.NewRat(1, 1)
	}
	if t.EffectiveBPS > 0 {
		return big.NewRat(t.EffectiveBPS, 10000)
	}
	// Orders accepted before the platform policy retain the unrounded product.
	factor := big.NewRat(t.MultiplierBPS, 10000)
	if t.ModelMultiplierBPS > 0 {
		factor.Mul(factor, big.NewRat(t.ModelMultiplierBPS, 10000))
	}
	return factor
}

// Procurement and the accounting valuation are never altered by a user's selling terms.
func saleFactor(f PriceSnapshot, r *Rule) (*big.Rat, error) {
	t := f.Sales
	if t == nil {
		return big.NewRat(1, 1), nil
	}
	factor := t.multiplier()
	var original *big.Rat
	var err error
	currency := ""
	switch {
	case r != nil && r.Sale != nil:
		currency = r.Sale.Rates.Currency
		original, err = r.Sale.minorMultiplier()
	case r != nil && r.Settlement == GatewaySettlement && r.GatewayFixedRate == "" && f.GatewayPolicy != nil:
		p := f.GatewayPolicy.Policy
		sale := CurrencySale{Rates: gateway.SupplierRates{Currency: "USD"},
			CNYPerCredit: p.CNYPerCredit, CNYPerUSD: p.CNYPerUSD}
		original, err = sale.minorMultiplier()
		currency = "USD"
	}
	if err != nil {
		return nil, err
	}
	rate := ""
	if currency == "CNY" {
		rate = t.PointsPerCNY
	}
	if currency == "USD" {
		rate = t.PointsPerUSD
	}
	if currency != "" && rate == "" && t.EffectiveBPS > 0 {
		return nil, ErrPricing
	}
	if rate != "" {
		n, err := amount(rate, false)
		if err != nil || n <= 0 || original == nil || original.Sign() <= 0 {
			return nil, ErrPricing
		}
		factor.Mul(factor, big.NewRat(n, 1)).Quo(factor, original)
	}
	return factor, nil
}
func groupedAmount(f PriceSnapshot, r *Rule, base int64) (int64, error) {
	factor, err := saleFactor(f, r)
	if err != nil {
		return 0, err
	}
	return roundedMinorUnits(factor.Mul(factor, big.NewRat(base, 1)))
}

// Recover the fractional part before applying group exchange rates. The base
// also contains integer-valued add-ons. Keep those and round the combined order once.
func groupedExact(f PriceSnapshot, r *Rule, base int64, raw *big.Rat) (int64, error) {
	if raw == nil {
		return groupedAmount(f, r, base)
	}
	rounded, err := roundedMinorUnits(raw)
	if err != nil || rounded > base {
		return 0, ErrPricing
	}
	factor, err := saleFactor(f, r)
	if err != nil {
		return 0, err
	}
	return combineSale(f, r, raw, base-rounded, factor)
}

// Manually entered extras are credits, even when the main rate is fiat.
// Automatically marked-up extras follow the same currency as the main rate.
// Legacy snapshots keep the previous whole-order conversion.
func combineSale(f PriceSnapshot, r *Rule, raw *big.Rat, extra int64, factor *big.Rat) (int64, error) {
	if f.RetailExtras != "" {
		subtotal, ok := new(big.Rat).SetString(f.RetailExtras)
		if !ok || subtotal.Sign() < 0 {
			return 0, ErrPricing
		}
		return roundedMinorUnits(subtotal.Add(subtotal, new(big.Rat).Mul(raw, factor)))
	}
	addFactor := factor
	if f.Sales != nil && f.Sales.EffectiveBPS > 0 && r != nil && !r.automaticExtras() {
		addFactor = f.Sales.multiplier()
	}
	total := new(big.Rat).Mul(raw, factor)
	total.Add(total, new(big.Rat).Mul(big.NewRat(extra, 1), addFactor))
	return roundedMinorUnits(total)
}
func groupedWithExtras(f PriceSnapshot, r *Rule, base, extra int64) (int64, error) {
	if extra < 0 || extra > base {
		return 0, ErrPricing
	}
	factor, err := saleFactor(f, r)
	if err != nil {
		return 0, err
	}
	return combineSale(f, r, big.NewRat(base-extra, 1), extra, factor)
}
func groupedFixed(f PriceSnapshot, r *Rule, base, quantity int64, refs int) (int64, error) {
	if f.RetailExtras != "" && r != nil && r.Sale == nil {
		return groupedWithExtras(f, r, base, f.AdditionalSale)
	}
	if r == nil || r.Sale == nil || f.Sales == nil && f.RetailExtras == "" {
		return groupedAmount(f, r, base)
	}
	v, err := r.Sale.fixedValue(quantity, refs)
	if err != nil {
		return 0, err
	}
	return groupedExact(f, r, base, v)
}
func groupedUsage(f PriceSnapshot, r *Rule, base int64, u TokenUsage) (int64, error) {
	if r.Settlement == APIMartBilledTokens {
		var zero int64
		u = TokenUsage{Input: &zero, Output: u.Output}
	}
	rates, ok := exactRates(r)
	if !ok {
		return 0, ErrPricing
	}
	input, cached, output, err := tokenQuantities(u, rates[0].Cmp(rates[2]) != 0)
	if err != nil {
		return 0, err
	}
	total := new(big.Rat)
	for i, n := range []int64{input, output, cached} {
		total.Add(total, new(big.Rat).Mul(rates[i], big.NewRat(n, 1)))
	}
	return groupedExact(f, r, base, total)
}
func groupedBudget(f PriceSnapshot, in ExecutionInput, selected Rule) (int64, error) {
	n, err := groupedCeiling(f, in, selected)
	if err != nil {
		return 0, err
	}
	for _, r := range f.Price.Rules {
		if r.Action != "inference" && r.Action != "compaction" {
			continue
		}
		x, err := groupedCeiling(f, in, r)
		if err != nil {
			return 0, err
		}
		n = max(n, x)
	}
	calls := int64(in.BudgetCalls)
	if calls <= 0 || calls > MaxAmount/max(n, 1) {
		return 0, ErrPricing
	}
	return n * calls, nil
}
func groupedCeiling(f PriceSnapshot, in ExecutionInput, r Rule) (int64, error) {
	n, err := callCeiling(in, r)
	if err != nil {
		return 0, err
	}
	if err = f.freezeItemSales(&r, QuoteInput{}, 0); err != nil {
		return 0, err
	}
	extra, _, err := itemTotals(r.Items, QuoteInput{}, 0)
	if err != nil {
		return 0, err
	}
	if r.Unit != "token" {
		f.AdditionalSale = extra
		return groupedFixed(f, &r, n, 1, 0)
	}
	var high int64
	for _, cached := range []int64{0, in.InputLimit} {
		u := TokenUsage{Input: &in.InputLimit, Output: &in.OutputLimit, CachedInput: &cached}
		base, err := tokenSaleAmount(*r.Tokens, r.Sale, u)
		if err != nil {
			return 0, err
		}
		value, err := groupedUsage(f, &r, base+extra, u)
		if err != nil {
			return 0, err
		}
		high = max(high, value)
	}
	return high, nil
}
func groupedText(f PriceSnapshot, r *Rule, v string) (string, error) {
	if v == "" {
		return "", nil
	}
	n, err := amount(v, false)
	if err != nil {
		return "", err
	}
	n, err = groupedAmount(f, r, n)
	return strconv.FormatInt(n, 10), err
}
func settledAmount(f PriceSnapshot, n int64) (int64, error) {
	rule := &Rule{Sale: f.TokenSale, Settlement: f.Settlement}
	n, err := groupedAmount(f, rule, n)
	if err != nil {
		return 0, err
	}
	if f.LegacyMilli {
		n = ((n + 999) / 1000) * 1000
	}
	return roundChargeAmount(n, f.WholeCredits), nil
}

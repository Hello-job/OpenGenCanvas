package credits

import (
	"math/big"
	"strconv"
	"strings"

	"opengencanvas.local/server/internal/gateway"
)

// ItemMoney is independent of both the main selling currency and the supplier cost.
// The saved conversion is only the base price shown by an ungrouped admin preview.
type ItemMoney struct {
	Currency     string `json:"currency"`
	Rate         string `json:"rate"`
	CNYPerCredit string `json:"cnyPerCredit"`
	CNYPerUSD    string `json:"cnyPerUsd,omitempty"`
}

func (m ItemMoney) unit(t *SalesTerms) (*big.Rat, error) {
	rate := gateway.CostValue(m.Rate)
	if rate == nil || rate.Sign() <= 0 || m.Currency != "USD" && m.Currency != "CNY" {
		return nil, ErrCostInputs
	}
	if t == nil {
		conversion := CurrencySale{Rates: gateway.SupplierRates{Currency: m.Currency},
			CNYPerCredit: m.CNYPerCredit, CNYPerUSD: m.CNYPerUSD}
		factor, err := conversion.minorMultiplier()
		if err != nil {
			return nil, err
		}
		return rate.Mul(rate, factor), nil
	}
	raw := t.PointsPerCNY
	if m.Currency == "USD" {
		raw = t.PointsPerUSD
	}
	n, err := amount(raw, false)
	if err != nil || n <= 0 {
		return nil, ErrPricing
	}
	return rate.Mul(rate, big.NewRat(n, 1)).Mul(rate, t.multiplier()), nil
}

func compileItemSales(items []ChargeItem) error {
	for i := range items {
		item := &items[i]
		if item.FixedCredits && (item.SaleMoney != nil || item.SaleRate == "") {
			return ErrInvalid
		}
		if item.SaleMoney == nil {
			continue
		}
		rate, err := item.SaleMoney.unit(nil)
		if err != nil {
			return err
		}
		n, err := roundedMinorUnits(rate)
		if err != nil || n <= 0 {
			return ErrConversion
		}
		// Recompute even for imports and copies carrying a previously compiled rate.
		item.SaleRate = strconv.FormatInt(n, 10)
	}
	return nil
}

func (i ChargeItem) retailUnit(f PriceSnapshot, r *Rule) (*big.Rat, error) {
	if i.SaleMoney != nil {
		return i.SaleMoney.unit(f.Sales)
	}
	n, err := amount(i.SaleRate, false)
	if err != nil {
		return nil, err
	}
	factor := f.Sales.multiplier()
	if !i.FixedCredits && r.automaticExtras() {
		factor, err = saleFactor(f, r)
		if err != nil {
			return nil, err
		}
	}
	return factor.Mul(factor, big.NewRat(n, 1)), nil
}

func (r Rule) individualSales() bool {
	for _, item := range r.Items {
		if item.SaleMoney != nil || item.FixedCredits {
			return true
		}
	}
	return false
}

// Keep the unrounded subtotal, including group terms, through settlement.
// Base totals still contain compiled add-ons, which combineSale replaces once.
func (f *PriceSnapshot) freezeItemSales(r *Rule, in QuoteInput, refs int) error {
	f.RetailExtras = ""
	if !r.individualSales() {
		return nil
	}
	sum := new(big.Rat)
	for _, item := range r.Items {
		if item.SaleRate == "" {
			continue
		}
		unit, err := item.retailUnit(*f, r)
		if err != nil {
			return err
		}
		qty, _, err := item.quantity(in, refs)
		if err != nil {
			return err
		}
		sum.Add(sum, unit.Mul(unit, big.NewRat(qty, 1)))
	}
	if _, err := roundedMinorUnits(sum); err != nil {
		return err
	}
	f.RetailExtras = sum.RatString()
	return nil
}

func (item ChargeItem) quantity(in QuoteInput, images int) (int64, bool, error) {
	if item.MinOutputSeconds > 0 {
		seconds, err := requestedSeconds(in.Parameters["duration"])
		if err != nil || seconds < item.MinOutputSeconds {
			return 0, false, err
		}
	}
	n, err := itemQuantity(item.Meter, in, images)
	if err != nil || n < 0 {
		return 0, false, ErrPricing
	}
	return max(n-item.Included, 0), true, nil
}

func (f *PriceSnapshot) prepareItemSales(r *Rule, in QuoteInput, refs int) error {
	if err := f.freezeItemSales(r, in, refs); err != nil || f.RetailExtras == "" {
		return err
	}
	n, _, err := itemTotals(r.Items, in, refs)
	f.AdditionalSale = n
	return err
}

func applyRetailPreview(f PriceSnapshot, r *Rule, in PricePreviewInput, p CostPolicy, out *PricePreview) error {
	if out.Amount != nil && (f.Sales != nil || r.individualSales()) {
		q := QuoteInput{Parameters: in.Parameters, Prompt: strings.TrimSpace(in.Prompt),
			referenceMS: in.ReferenceDurationMS}
		v, err := groupedPreview(f, r, *out.Amount, q, in.ReferenceImageCount, in.Usage, out.ImageOutput)
		if err != nil {
			return err
		}
		n, err := amount(v, false)
		if err != nil {
			return err
		}
		out.Amount = &v
		out.Margin = previewMargin(p, n, out.SupplierEstimate)
	}
	return previewReserve(f, r, in, out)
}

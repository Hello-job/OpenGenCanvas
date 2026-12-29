package credits

import (
	"encoding/json"
	"math/big"
	"strconv"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
)

func groupedPreview(f PriceSnapshot, r *Rule, value string, in QuoteInput,
	refs int, usage *TokenUsage, image *ImageOutput) (string, error) {
	if f.Sales == nil && !r.individualSales() || value == "" {
		return value, nil
	}
	if err := f.prepareItemSales(r, in, refs); err != nil {
		return "", err
	}
	n, err := amount(value, false)
	if err != nil {
		return "", err
	}
	if image != nil {
		var zero int64
		usage = &TokenUsage{Input: &zero, Output: &image.Tokens}
	}
	switch {
	case r.Unit != "token":
		quantity, e := meterQuantity(r.Unit, in)
		if e != nil {
			return "", e
		}
		n, err = groupedFixed(f, r, n, quantity, refs)
	case usage != nil && r.Settlement != APIMartBilledUSD:
		n, err = groupedUsage(f, r, n, *usage)
	default:
		extra, _, e := itemTotals(r.Items, in, refs)
		if e != nil {
			return "", e
		}
		n, err = groupedWithExtras(f, r, n, extra)
	}
	return strconv.FormatInt(n, 10), err
}

// Only use a receipt after executionSale has validated its identity, currency and counters.
func settledCharge(f PriceSnapshot, c *ExecutionCharge, base int64) (int64, error) {
	if f.Expression != nil {
		return groupedAmount(f, &Rule{}, base)
	}
	if f.Sales == nil || f.LegacyMilli || f.WholeCredits {
		return settledAmount(f, base)
	}
	r := &Rule{Sale: f.TokenSale, Tokens: f.Tokens, Settlement: f.Settlement}
	r.AutoExtras = f.AutoExtras
	if f.Settlement == GatewaySettlement && f.Price != nil {
		// Historical fixed-price gateway orders still required a receipt.
		if original := selectPriceRule(*f.Price, nil, c.Action); original != nil && original.GatewayFixedRate != "" {
			return groupedAmount(f, original, base)
		}
	}
	if f.Settlement != GatewaySettlement && f.Settlement != APIMartBilledUSD {
		return groupedUsage(f, r, base, pixelFrameUsage(f, readTokenUsage(c.Usage)))
	}
	var b metering.Receipt
	if c.SupplierBillJSON == nil || json.Unmarshal([]byte(*c.SupplierBillJSON), &b) != nil {
		return 0, ErrPricing
	}
	var v *big.Rat
	if f.Settlement == GatewaySettlement {
		quota, err := strconv.ParseInt(b.Credits, 10, 64)
		if err != nil {
			return 0, ErrPricing
		}
		v, err = gatewayValue(f, quota)
		if err != nil {
			return 0, err
		}
	} else {
		usd, rate := gateway.CostValue(b.Amount), gateway.CostValue(f.BillMinorPerUSD)
		if usd == nil || rate == nil {
			return 0, ErrPricing
		}
		v = usd.Mul(usd, rate)
	}
	return groupedExact(f, r, base, v)
}

package credits

import (
	"testing"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
)

func TestGatewaySampleAndSales(t *testing.T) {
	r := Rule{Unit: "request", Rate: "10000000", Settlement: GatewaySettlement}
	f := PriceSnapshot{GatewayPolicy: &GlobalPolicy{Policy: CostPolicy{MarkupPercent: "0",
		CNYPerCredit: "1", CNYPerUSD: "10"}},
		GatewayQuotaPerUnit: 100}
	p, e := previewGateway(f, &r, nil)
	if e != nil || p.Reserve != "10000000" || p.Amount != nil || p.Margin != nil {
		t.Fatal(p, e)
	}
	n := int64(20)
	p, e = previewGateway(f, &r, &n)
	if e != nil || *p.Amount != "2000000" || !p.Estimated || p.ExceedsReserve {
		t.Fatal(p, e)
	}
	n = 101
	p, e = previewGateway(f, &r, &n)
	if e != nil || !p.ExceedsReserve {
		t.Fatal(p, e)
	}
	f.Sales = terms(&sales.Group{MultiplierBPS: 8000, PointsPerUSD: "7000000",
		Models: map[string]sales.Override{"m": {MultiplierBPS: 5000, PointsPerUSD: "5000000"}}}, "m")
	n = 20
	p, e = previewGateway(f, &r, &n)
	if e != nil || p.Reserve != "2000000" || *p.Amount != "400000" {
		t.Fatal(p, e)
	}
	f.Settlement = GatewaySettlement
	v, e := settledAmount(f, 2000000)
	if e != nil || v != 400000 {
		t.Fatal(v, e)
	}
	v, e = settledAmount(PriceSnapshot{LegacyMilli: true}, 1000001)
	if e != nil || v != 1001000 {
		t.Fatal(v, e)
	}
	v, e = settledCharge(PriceSnapshot{Sales: &SalesTerms{MultiplierBPS: 5000}, LegacyMilli: true},
		&ExecutionCharge{}, 2000001)
	if e != nil || v != 1001000 {
		t.Fatal("legacy group settlement", v, e)
	}
	v, e = settledAmount(PriceSnapshot{}, 1000001)
	if e != nil || v != 1000001 {
		t.Fatal(v, e)
	}
}
func TestReleasedReceiptLoss(t *testing.T) {
	var s financeSum
	c := ExecutionCharge{State: "released", Mode: platform.CreditBillingEnforced, UpstreamState: "failed",
		PriceSnapshotJSON: `{"valuation":{"policy":{"cnyPerCredit":"1","cnyPerUsd":"7"}}}`}
	s.add(c, ExecutionView{SupplierBill: &metering.Receipt{Currency: "USD", Amount: "0.03"}})
	s.add(c, ExecutionView{SupplierBill: &metering.Receipt{Currency: "QUOTA", Amount: "100"}})
	r := s.result()
	if r.LossOrders != 1 || r.LossCNY != "0.21" || r.Failed != 2 || r.ReceiptProfit != "" {
		t.Fatal(r)
	}
}

func TestGroupRoundsOnlyFinalPrice(t *testing.T) {
	f := PriceSnapshot{Sales: &SalesTerms{MultiplierBPS: 20000, PointsPerUSD: "1000000"}}
	r := Rule{Unit: "request", Sale: &CurrencySale{CNYPerUSD: "7", CNYPerCredit: "1",
		Rates: gateway.SupplierRates{Currency: "USD", Rate: "0.00000045"}}}
	// The raw platform price is 3.15 microcredits. Applying the group to the rounded
	// four would incorrectly charge two instead of one.
	n, err := groupedFixed(f, &r, 4, 1, 0)
	if err != nil || n != 1 {
		t.Fatal(n, err)
	}
	one, zero := int64(1), int64(0)
	r = Rule{Unit: "token", Tokens: &TokenRates{Input: "1", Output: "2"}}
	n, err = groupedUsage(f, &r, 1, TokenUsage{Input: &one, Output: &zero})
	if err != nil || n != 1 {
		t.Fatal(n, err)
	}
}

func TestSalesMultipliersRoundCombinedBasisPoints(t *testing.T) {
	g := &sales.Group{MultiplierBPS: 3333, Models: map[string]sales.Override{"m": {MultiplierBPS: 3333}}}
	f := PriceSnapshot{Sales: terms(g, "m")}
	// 0.3333 × 0.3333 rounds up to 1111 basis points.
	n, err := groupedAmount(f, nil, 100*Scale)
	if err != nil || n != 11110000 {
		t.Fatal(n, err)
	}
}

func TestMixedSalesCurrenciesAndHistoricalOrders(t *testing.T) {
	g := &sales.Group{MultiplierBPS: 10000, PointsPerUSD: "20000000"}
	f := PriceSnapshot{Sales: terms(g, "direct")}
	r := Rule{Unit: "request", Sale: &CurrencySale{CNYPerCredit: "1", CNYPerUSD: "10",
		Rates: gateway.SupplierRates{Currency: "USD", Rate: "1"}},
		Items: []ChargeItem{{Meter: "request", SaleRate: "2000000"}}}
	base, _, _, err := standardPriceAmount(&r, QuoteInput{}, 0)
	if err != nil || base != 12000000 {
		t.Fatal(base, err)
	}
	got, err := groupedFixed(f, &r, base, 1, 0)
	if err != nil || got != 22000000 {
		t.Fatal(got, err)
	}
	p, err := retailTier(f, &r)
	if err != nil || p.Amount != "20000000" || !p.Extras {
		t.Fatal(p, err)
	}
	r.AutoExtras = true
	got, err = groupedFixed(f, &r, base, 1, 0)
	if err != nil || got != 24000000 {
		t.Fatal("automatic extra", got, err)
	}
	r.AutoExtras = false
	f.Sales = &SalesTerms{MultiplierBPS: 10000, PointsPerUSD: "20000000"}
	got, err = groupedFixed(f, &r, base, 1, 0)
	if err != nil || got != 24000000 {
		t.Fatal("legacy order", got, err)
	}
	g.PointsPerUSD = ""
	f.Sales = terms(g, "direct")
	if _, err = groupedFixed(f, &r, base, 1, 0); err != ErrPricing {
		t.Fatal("missing USD must block", err)
	}
}

func TestTokenGroupEstimateReserveAndSettlement(t *testing.T) {
	g := &sales.Group{MultiplierBPS: 5000, PointsPerUSD: "20000000"}
	f := PriceSnapshot{Sales: terms(g, "direct")}
	r := Rule{Unit: "token", Sale: &CurrencySale{CNYPerCredit: "1", CNYPerUSD: "10",
		Rates: gateway.SupplierRates{Currency: "USD", Input: "1", Output: "2"}},
		Items: []ChargeItem{{Meter: "request", SaleRate: "2000000"}}}
	r, err := compileCurrency(r)
	if err != nil {
		t.Fatal(err)
	}
	f.Tokens, f.TokenSale = r.Tokens, r.Sale
	n, zero := int64(tokensPerRate), int64(0)
	usage := TokenUsage{Input: &n, Output: &zero}
	quote, err := groupedPreview(f, &r, "12000000", QuoteInput{}, 0, &usage, nil)
	if err != nil || quote != "11000000" {
		t.Fatal(quote, err)
	}
	reserve, err := groupedWithExtras(f, &r, 12000000, 2000000)
	if err != nil || reserve != 11000000 {
		t.Fatal(reserve, err)
	}
	r.Reserve = "10000000"
	over := "11000001"
	preview := PricePreview{Amount: &over}
	if err = previewReserve(f, &r, PricePreviewInput{}, &preview); err != nil ||
		preview.Reserve != "11000000" || !preview.ExceedsReserve {
		t.Fatal("simulated reserve", preview, err)
	}
	charged, err := groupedUsage(f, &r, 12000000, usage)
	if err != nil || charged != reserve {
		t.Fatal(charged, err)
	}
	tier, err := retailTier(f, &r)
	if err != nil || tier.Input != "10000000" || tier.Output != "20000000" {
		t.Fatal(tier, err)
	}
}

func TestSwitchUsesFrozenPriceOwnerAndRejectsIncrease(t *testing.T) {
	g := &sales.Group{MultiplierBPS: 10000, Models: map[string]sales.Override{
		"a": {MultiplierBPS: 8000}, "b": {MultiplierBPS: 5000}, "c": {MultiplierBPS: 9000}},
		Platform: sales.Platform{Version: 1, MultiplierBPS: 7000, Models: map[string]int64{"b": 6000}}}
	a := terms(g, "a")
	a.Alternatives = map[string]SalesTerms{"a": *terms(g, "a"), "b": *terms(g, "b"), "c": *terms(g, "c")}
	g.Models["b"] = sales.Override{MultiplierBPS: 10000}
	rules := []Rule{{Unit: "request", Rate: "1000000"}}
	old := PriceSnapshot{Price: &Price{ModelID: "a", Rules: rules}, Sales: a}
	amount := int64(560000)
	c := ExecutionCharge{Action: "generation", Kind: "image", Amount: &amount}
	for _, id := range []string{"c", "missing", "b"} {
		copy := old
		next := PriceSnapshot{Price: &Price{ModelID: id, Rules: rules}, Channel: &ChannelSnapshot{}}
		got, err := replacementPrice(c, &copy, next, QuoteInput{}, 0)
		if id != "b" {
			if err != ErrPricing {
				t.Fatal("accepted unapproved replacement", id, err)
			}
			continue
		}
		if err != nil || got == nil || *got != 300000 || copy.Sales.PricingModelID != "b" {
			t.Fatal(got, err)
		}
	}
}

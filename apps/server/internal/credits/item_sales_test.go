package credits

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/sales"
)

func TestIndividualItemCurrencies(t *testing.T) {
	g := sales.Group{MultiplierBPS: 5000, PointsPerCNY: "3000000", PointsPerUSD: "20000000"}
	f := PriceSnapshot{Sales: terms(&g, "m")}
	r := Rule{Unit: "token", Reserve: "10000000", AutoExtras: true,
		Sale: &CurrencySale{Rates: gateway.SupplierRates{Currency: "USD", Input: "1", Output: "2"},
			CNYPerCredit: "1", CNYPerUSD: "10"},
		Items: []ChargeItem{
			{Meter: "request", SaleRate: "2000000", FixedCredits: true},
			{Meter: "request", SaleRate: "1000000"},
			{Meter: "request",
				SaleMoney: &ItemMoney{Currency: "USD", Rate: "0.5", CNYPerCredit: "1", CNYPerUSD: "10"}},
			{Meter: "request",
				SaleMoney: &ItemMoney{Currency: "CNY", Rate: "2", CNYPerCredit: "1"}},
		}}
	rules := []Rule{r}
	if err := compileSaleRules(rules); err != nil {
		t.Fatal(err)
	}
	r = rules[0]
	if err := f.prepareItemSales(&r, QuoteInput{}, 0); err != nil {
		t.Fatal(err)
	}
	// 50% of (20 main + 2 fixed + 2 inherited + 10 USD + 6 CNY) = 20.
	if f.RetailExtras != "10000000" || f.AdditionalSale != 10000000 {
		t.Fatal(f.RetailExtras, f.AdditionalSale)
	}
	n, z := int64(tokensPerRate), int64(0)
	usage := TokenUsage{Input: &n, Output: &z}
	v, err := groupedPreview(f, &r, "20000000", QuoteInput{}, 0, &usage, nil)
	if err != nil || v != "20000000" {
		t.Fatal(v, err)
	}
	var preview PricePreview
	err = previewReserve(f, &r, PricePreviewInput{}, &preview)
	if err != nil || preview.Reserve != v {
		t.Fatal(preview, err)
	}
	f.TokenSale, f.Tokens = r.Sale, r.Tokens
	raw, err := json.Marshal(f)
	if err != nil {
		t.Fatal(err)
	}
	var restored PriceSnapshot
	if err = json.Unmarshal(raw, &restored); err != nil {
		t.Fatal(err)
	}
	c := ExecutionCharge{Usage: json.RawMessage(`{"prompt_tokens":1000000,"completion_tokens":0}`)}
	got, err := settledCharge(restored, &c, 20000000)
	if err != nil || got != 20000000 {
		t.Fatal(got, err)
	}
	cheaper := r
	cheaper.Items = append([]ChargeItem{}, r.Items...)
	cheaper.Items[2].SaleMoney = &ItemMoney{Currency: "CNY", Rate: "3", CNYPerCredit: "1"}
	if !cheaperTokens(f, f, &r, &cheaper) || cheaperTokens(f, f, &cheaper, &r) {
		t.Fatal("compare actual add-on units on replacement")
	}
	g.PointsPerCNY = ""
	blocked := PriceSnapshot{Sales: terms(&g, "m")}
	if err = blocked.prepareItemSales(&r, QuoteInput{}, 0); err != ErrPricing {
		t.Fatal("missing CNY", err)
	}
}

func TestItemSaleRoundsOnceAndChecksInput(t *testing.T) {
	r := Rule{Unit: "request", Rate: "1", Items: []ChargeItem{
		{Meter: "request", SaleRate: "999",
			SaleMoney: &ItemMoney{Currency: "CNY", Rate: "0.0000001", CNYPerCredit: "1"}},
		{Meter: "request",
			SaleMoney: &ItemMoney{Currency: "USD", Rate: "0.0000001", CNYPerCredit: "1", CNYPerUSD: "7"}},
	}}
	if err := compileItemSales(r.Items); err != nil || r.Items[0].SaleRate != "1" {
		t.Fatal("recompile base", err)
	}
	f := PriceSnapshot{Sales: terms(&sales.Group{MultiplierBPS: 10000,
		PointsPerCNY: "1000000", PointsPerUSD: "7000000"}, "m")}
	base, _, _, err := standardPriceAmount(&r, QuoteInput{}, 0)
	if err != nil || base != 3 {
		t.Fatal(base, err)
	}
	got, err := groupedPreview(f, &r, "3", QuoteInput{}, 0, nil, nil)
	if err != nil || got != "2" {
		t.Fatal("must round sum of 1 + 0.1 + 0.7 only once", got, err)
	}
	draft := "3"
	preview := PricePreview{Amount: &draft}
	err = applyRetailPreview(PriceSnapshot{}, &r, PricePreviewInput{}, CostPolicy{}, &preview)
	if err != nil || *preview.Amount != "2" {
		t.Fatal("base preview", preview, err)
	}
	for _, m := range []ItemMoney{
		{Currency: "USD", Rate: "1", CNYPerCredit: "1"},
		{Currency: "EUR", Rate: "1", CNYPerCredit: "1"},
		{Currency: "CNY", Rate: "-1", CNYPerCredit: "1"},
	} {
		if err = compileItemSales([]ChargeItem{{SaleMoney: &m}}); err == nil {
			t.Fatal("accepted invalid sale", m)
		}
	}
}

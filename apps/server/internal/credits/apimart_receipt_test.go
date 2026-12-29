package credits

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func TestAPIMartReceiptSettlement(t *testing.T) {
	// The published price is frozen before a subsequent global price change.
	price := PriceSnapshot{Settlement: APIMartBilledUSD, BillMinorPerUSD: "280000000",
		Tokens: &TokenRates{Input: "1", Output: "1"}, WholeCredits: true}
	snapshot, err := json.Marshal(price)
	if err != nil {
		t.Fatal(err)
	}
	c := ExecutionCharge{PricingStatus: "metered", PriceSnapshotJSON: string(snapshot),
		Usage: json.RawMessage(`{"output_tokens":90000}`)}
	key, why := settleExecution(&c, map[string]any{}, "")
	if key != "usage_pending" || why != "supplier_bill_unavailable" || c.Consumed != nil {
		t.Fatalf("missing bill: %s %s", key, why)
	}
	for _, sample := range []struct {
		bill     string
		expected int64
	}{
		{`{"amount":"0.0144","currency":"USD"}`, 5000000},
		{`{"amount":"0","currency":"USD"}`, 0},
	} {
		c.SupplierBillJSON = &sample.bill
		key, _ = settleExecution(&c, map[string]any{}, "")
		if key != "settled" || c.Consumed == nil || *c.Consumed != sample.expected {
			t.Fatalf("wrong settlement: %s", key)
		}
	}
	other := `{"amount":"2","currency":"CNY"}`
	c.SupplierBillJSON = &other
	if _, err := executionSale(price, &c); err == nil {
		t.Fatal("foreign currency must not settle as USD")
	}
}

func TestGPTImage26SizeQualityEstimate(t *testing.T) {
	rule := Rule{BillMinorPerUSD: "280000", Cost: &gateway.SupplierRates{Input: "4", Output: "24", Currency: "USD"}}
	for _, sku := range []string{"gpt-image-2.6-flare", "gpt-image-2.6-sunburst"} {
		for _, res := range []string{"1k", "2k", "4k"} {
			for _, ratio := range []string{
				"auto", "1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3", "5:4",
				"4:5", "2:1", "1:2", "21:9", "9:21", "3:1", "1:3"} {
				var last int64
				for _, quality := range []string{"low", "medium", "high", "xhigh", "max", "auto"} {
					p := map[string]any{"resolution": res, "ratio": ratio, "quality": quality}
					n, _, err := gptImageEstimate(sku, &rule, p, "一只猫", 0)
					if err != nil || n < last || n == 0 || quality == "auto" && n != last {
						t.Fatalf("%s %v: %d %v", sku, p, n, err)
					}
					last = n
				}
			}
		}
	}
	p := map[string]any{"resolution": "1k", "ratio": "1:1", "quality": "medium"}
	n, c, err := gptImageEstimate("gpt-image-2.6-flare", &rule, p, "", 2)
	if err != nil || c.Amount != "0.0544368" || n != 15243 {
		t.Fatalf("reference estimate: %v %v %d", c, err, n)
	}
}

func TestImageTierDoesNotChangeUsageOrHold(t *testing.T) {
	plugin := gptImage26Plugin{}
	q := quotePrice{
		media: &storefront.Execution{MediaTarget: models.MediaTarget{
			Model: models.PublicModel{Kind: "image"}, UpstreamModel: "gpt-image-2.6-sunburst",
		}},
		rule: &Rule{Unit: "token", Settlement: APIMartBilledUSD, BillMinorPerUSD: "280000000",
			Cost: &gateway.SupplierRates{Input: "4", Output: "24", Currency: "USD"}},
		frozen: PriceSnapshot{Sales: &SalesTerms{EffectiveBPS: 15000}},
	}
	params := map[string]any{"resolution": "4k", "ratio": "1:1", "quality": "medium"}
	in := EstimateInput{Input: QuoteInput{Parameters: params}}
	out := Estimate{Amount: "49331520", Reserve: "171000000", Estimated: true}
	// 824 tokens * 24 USD/million * 280 credits/USD * 1.5 rounds to 8, plus 5 and 40.
	if tier := plugin.estimate(plugin.defaults(), q, in, 0, out); tier != "53000000" ||
		params["resolution"] != "4k" || params["quality"] != "medium" {
		t.Fatal(tier, params)
	}
	out.Reserve = "52000000"
	if tier := plugin.estimate(plugin.defaults(), q, in, 0, out); tier != "" {
		t.Fatal("display tier exceeded the hold", tier)
	}
	for base, want := range map[string]string{
		"0": "", "1": "1000000", "12499999": "12000000", "12500000": "13000000",
	} {
		if tier := imageTierAmount(defaultImageTiers(), "low", "1k", base, "20000000"); tier != want {
			t.Fatal(base, tier, want)
		}
	}
}

func TestImageTierSteps(t *testing.T) {
	tiers := defaultImageTiers()
	for quality, want := range map[string]string{
		"low": "7000000", "medium": "12000000", "high": "15000000",
		"xhigh": "26000000", "max": "59000000", "auto": "59000000", "unknown": "",
	} {
		if got := imageTierAmount(tiers, quality, "1k", "6921600", "171000000"); got != want {
			t.Fatal(quality, got, want)
		}
	}
	tiers.Base, tiers.HighStep, tiers.ResolutionStep = 10, 10, 15
	if got := imageTierAmount(tiers, "high", "4k", "6921600", "55000000"); got != "55000000" {
		t.Fatal(got)
	}
	if got := imageTierAmount(tiers, "high", "auto", "6921600", "55000000"); got != "" {
		t.Fatal(got)
	}
}

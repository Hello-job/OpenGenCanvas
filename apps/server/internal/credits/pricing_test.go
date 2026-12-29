package credits

import (
	"encoding/json"
	"errors"
	"math"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
)

func TestPricingArithmetic(t *testing.T) {
	cases := []struct {
		name, unit, rate, prompt string
		params                   map[string]any
		want                     int64
		fail                     bool
	}{
		{name: "fixed minor units", unit: "request", rate: "1251", prompt: "a", want: 1251},
		{name: "unicode thousand boundary", unit: "kilochars", rate: "1001", prompt: strings.Repeat("字", 1001), want: 2002},
		{name: "thousand exact", unit: "kilochars", rate: "1001", prompt: strings.Repeat("字", 1000), want: 1001},
		{name: "numeric seconds", unit: "second", rate: "1250", prompt: "v", params: map[string]any{"duration": float64(5)}, want: 6250},
		{
			name: "fractional seconds", unit: "second", rate: "1250",
			params: map[string]any{"duration": 5.125}, want: 7500,
		},
		{name: "string seconds", unit: "second", rate: "1250", prompt: "v", params: map[string]any{"duration": "10"}, want: 12500},
		{name: "no auto duration", unit: "second", rate: "1000", prompt: "v", fail: true},
		{name: "overflow", unit: "second", rate: "9000000000000000", prompt: "v", params: map[string]any{"duration": float64(2)}, fail: true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			p := Price{Rules: []Rule{{When: map[string]any{}, Unit: c.unit, Rate: c.rate}}}
			n, _, _, e := priceAmount(p, QuoteInput{Prompt: c.prompt, Parameters: c.params})
			if c.fail {
				if !errors.Is(e, ErrPricing) {
					t.Fatal(n, e)
				}
			} else if e != nil || n != c.want {
				t.Fatal(n, e)
			}
		})
	}
}

func TestMediaChargeRoundsAfterPricingUsage(t *testing.T) {
	params := map[string]any{"duration": float64(8)}
	rule := &VideoEstimateRule{Formula: outputWithReference, Rate: "22680000"}
	total, err := videoEstimateAmount(rule, params, 10125)
	if err != nil || total != 430920000 || roundChargeAmount(total, true) != 431000000 {
		t.Fatalf("expected 19 billable seconds and 431 credits, got %d: %v", total, err)
	}
	if roundChargeAmount(0, true) != 0 || roundChargeAmount(MaxAmount-1, true) != MaxAmount {
		t.Fatal("rounding changed the free or maximum charge boundary")
	}
}

func TestMeteredSettlementUsesFrozenCreditRounding(t *testing.T) {
	for _, tc := range []struct {
		whole bool
		want  int64
	}{{false, 179550000}, {true, 180000000}} {
		snapshot, err := json.Marshal(PriceSnapshot{
			Tokens:     &TokenRates{Input: "0", Output: "1050000000"},
			Settlement: APIMartBilledTokens, WholeCredits: tc.whole,
		})
		if err != nil {
			t.Fatal(err)
		}
		charge := ExecutionCharge{PricingStatus: "metered", PriceSnapshotJSON: string(snapshot),
			Usage: json.RawMessage(`{"completion_tokens":171000}`)}
		settleExecution(&charge, map[string]any{}, "media_archived")
		if charge.Consumed == nil || *charge.Consumed != tc.want || charge.State != "settled" {
			t.Fatalf("expected %d using snapshot policy %t, got %+v", tc.want, tc.whole, ReceiptFor(charge))
		}
	}
}

func TestTokenPricingUsesExactCounters(t *testing.T) {
	cachedRate := "1"
	rates := TokenRates{Input: "100", Output: "200", CachedInput: &cachedRate}
	usage := readTokenUsage(SanitizeUsage([]byte(`{"prompt_tokens":3,"completion_tokens":1,
		"prompt_tokens_details":{"cached_tokens":1},"private":"not stored"}`)))
	if total, err := tokenAmount(rates, usage); err != nil || total != 1 {
		t.Fatal("round once after adding categories", total, err)
	}
	usage.CachedInput = nil
	if _, err := tokenAmount(rates, usage); !errors.Is(err, ErrPricing) {
		t.Fatal("missing cache evidence must not use a guessed allocation", err)
	}
	usage = readTokenUsage(SanitizeUsage([]byte(`{"input_tokens":null,"output_tokens":0}`)))
	if _, err := tokenAmount(TokenRates{Input: "100", Output: "200"}, usage); !errors.Is(err, ErrPricing) {
		t.Fatal("null input is missing evidence", err)
	}
	in, out := int64(math.MaxInt64), int64(1)
	usage = TokenUsage{Input: &in, Output: &out}
	maximum := TokenRates{Input: "9000000000000000", Output: "200"}
	if _, err := tokenAmount(maximum, usage); !errors.Is(err, ErrPricing) {
		t.Fatal("overflow must not wrap into a valid fee", err)
	}
}

func TestSupplierRatesDeriveTokenSales(t *testing.T) {
	override := "20"
	convert, err := convertPolicy(CostPolicy{MarkupPercent: "25", CNYPerCredit: "0.05", CNYPerUSD: "7"}, &override)
	if err != nil {
		t.Fatal(err)
	}
	cached := "0.000001"
	cost := &gateway.SupplierRates{Currency: "USD", Input: "1.60", Output: "8", CachedInput: &cached}
	sale, err := saleRule(Rule{Unit: "token", Cost: cost}, convert)
	if err != nil || sale.Tokens == nil || sale.Tokens.Input != "268800000" ||
		sale.Tokens.Output != "1344000000" || *sale.Tokens.CachedInput != "168" ||
		*sale.Cost.CachedInput != cached {
		t.Fatalf("incorrect rate conversion: %+v %v", sale, err)
	}
}

func TestCurrencyPriceArithmetic(t *testing.T) {
	usage := readTokenUsage([]byte(`{"input_tokens":750000,"output_tokens":0,"cached_tokens":250000}`))
	cached, inverseCache := "0.25", "4000000"
	for _, rates := range []gateway.SupplierRates{
		{Currency: "CNY", Input: "2", Output: "4", CachedInput: &cached},
		{Currency: "CNY", TokenBasis: "tokens_per_currency", Input: "500000", Output: "250000",
			CachedInput: &inverseCache},
	} {
		rule, err := compileCurrency(Rule{Unit: "token", Sale: &CurrencySale{Rates: rates, CNYPerCredit: "0.1"}})
		if err != nil {
			t.Fatal(err)
		}
		total, err := tokenSaleAmount(*rule.Tokens, rule.Sale, usage)
		if err != nil || total != 10625000 {
			t.Fatal("inverse and forward input with cache must agree", total, err)
		}
	}
	sale := &CurrencySale{Rates: gateway.SupplierRates{Currency: "USD", Rate: "0.000000004"},
		CNYPerCredit: "0.1", CNYPerUSD: "7"}
	rule, err := compileCurrency(Rule{Unit: "second", Sale: sale})
	if err != nil || rule.Rate != "1" {
		t.Fatal("unexpected single unit price", rule.Rate, err)
	}
	in := QuoteInput{Parameters: map[string]any{"duration": "4"}}
	total, _, _, err := standardPriceAmount(&rule, in, 0)
	if err != nil || total != 2 {
		t.Fatal("multiply seconds before rounding", total, err)
	}
	rate, err := roundedCurrency(gateway.CostValue("1"))
	if err != nil || rate != "1" {
		t.Fatal("whole currency rate changed", rate, err)
	}
	mixed := []Rule{rule, {Unit: "request", Rate: "1"}}
	if err := compileSaleRules(mixed); !errors.Is(err, ErrConversion) {
		t.Fatal("mixed paid currencies accepted", err)
	}
}

func TestFixedPriceIncludesReferenceImages(t *testing.T) {
	model := models.PricingDefinition{PublicModel: models.PublicModel{Kind: "image", MaxImages: 4}}
	rules := []Rule{{Action: "generation", Unit: "request", Sale: &CurrencySale{
		CNYPerCredit: "0.05", Rates: gateway.SupplierRates{Currency: "CNY", Rate: "0.18", ReferenceImage: "0.025"},
	}}}
	if err := validateModelPrices(model, rules); err != nil {
		t.Fatal(err)
	}
	total, err := fixedPriceAmount(&rules[0], 1, 2)
	if err != nil || total != 4600000 || roundChargeAmount(total, true) != 5000000 ||
		rules[0].ReferenceImageRate != "500000" {
		t.Fatalf("unexpected fixed price with two references: %d %v", total, err)
	}
	model.MaxImages = 0
	if err := validateModelPrices(model, rules); !errors.Is(err, ErrInvalid) {
		t.Fatal("reference surcharge accepted for a model without image inputs", err)
	}
	if _, err := fixedPriceAmount(&Rule{Rate: "8999999999999999", ReferenceImageRate: "2"}, 1, 1); err == nil {
		t.Fatal("reference surcharge overflow accepted")
	}
}

func TestPriceSelectionRejectsAmbiguity(t *testing.T) {
	m := models.PublicModel{Kind: "image", Fields: []models.Field{{Key: "resolution", Kind: "choices", Options: []models.Option{{Value: "2K"}, {Value: "4K"}}}}}
	rules := []Rule{{When: map[string]any{}, Unit: "request", Rate: "1000"}, {When: map[string]any{"resolution": "4K"}, Unit: "request", Rate: "3000"}}
	if e := validRules(m, rules); e != nil {
		t.Fatal(e)
	}
	n, _, _, e := priceAmount(Price{Rules: rules}, QuoteInput{Parameters: map[string]any{"resolution": "4K"}})
	if e != nil || n != 3000 {
		t.Fatal(n, e)
	}
	rules = append(rules, rules[1])
	if !errors.Is(validRules(m, rules), ErrInvalid) {
		t.Fatal("ambiguous tiers allowed")
	}
	if !errors.Is(validRules(m, []Rule{{When: map[string]any{}, Unit: "request", Rate: "0"}}), ErrInvalid) {
		t.Fatal("implicit free price")
	}
	if e := validRules(m, []Rule{{When: map[string]any{}, Unit: "request", Rate: "0", Free: true}}); e != nil {
		t.Fatal(e)
	}
	if !errors.Is(validRules(m, []Rule{{When: map[string]any{"resolution": "unsupported"}, Unit: "request", Rate: "1"}}), ErrInvalid) {
		t.Fatal("unsupported parameter priced")
	}
}

func TestMeteredReceiptCannotSpendReservationWithoutUsage(t *testing.T) {
	limit := int64(5000)
	c := ExecutionCharge{PricingStatus: "metered", Amount: &limit, Mode: "enforced",
		PriceSnapshotJSON: `{"tokens":{"input":"100","output":"200"}}`}
	settleExecution(&c, map[string]any{}, "archived")
	if c.State != "uncertain" || c.Consumed != nil {
		t.Fatal("absent usage consumed the authorization", c)
	}
}

func TestCompositeVideoMeters(t *testing.T) {
	rule := Rule{Items: []ChargeItem{
		{Name: "基础", Meter: refFloorSeconds, SaleRate: "900", Currency: "CNY", CostRate: "0.6"},
		{Name: "HDR", Meter: "second", SaleRate: "300", Currency: "CNY", CostRate: "0.1"},
	}}
	for _, tc := range []struct {
		ms, sale int64
		cost     string
	}{{3000, 10500, "6.5"}, {5000, 10500, "6.5"}, {8001, 14100, "8.9"}} {
		sample := QuoteInput{Parameters: map[string]any{"duration": float64(5)}, referenceMS: tc.ms}
		total, cost, err := itemTotals(rule.Items, sample, 0)
		if err != nil || cost == nil || cost.Amount != tc.cost || total != tc.sale {
			t.Fatalf("input %dms: %v %+v %v", tc.ms, total, cost, err)
		}
	}
	if _, _, err := itemTotals(rule.Items, QuoteInput{}, 0); err == nil {
		t.Fatal("missing usage accepted")
	}
	if _, _, err := itemTotals([]ChargeItem{{Meter: "request", SaleRate: "9000000000000000"},
		{Meter: "request", SaleRate: "1"}}, QuoteInput{}, 0); err == nil {
		t.Fatal("overflow accepted")
	}
}

func TestIndependentOutputTokenCostWithItems(t *testing.T) {
	output := int64(500000)
	rule := Rule{Unit: "second", CostUnit: "token", Cost: &gateway.SupplierRates{Currency: "USD",
		Input: "0", Output: "1.2"}}
	meter := supplierMeter(rule, QuoteInput{}, 0, &SupplierAmount{Currency: "USD", Amount: "0.1"})
	got := meter.estimate(TokenUsage{Output: &output})
	if got == nil || got.Amount != "0.7" || got.Currency != "USD" {
		t.Fatal(got)
	}
	rule.Cost.Input = "0.2"
	meter = supplierMeter(rule, QuoteInput{}, 0, &SupplierAmount{Currency: "USD", Amount: "0.1"})
	if meter.estimate(TokenUsage{Output: &output}) != nil {
		t.Fatal("partial cost presented as complete")
	}
}

func TestChargeItemModelCapabilities(t *testing.T) {
	tts := models.PublicModel{Kind: "audio", AudioMode: "tts"}
	rule := Rule{Action: "generation", Unit: "request", Rate: "0", Items: []ChargeItem{
		{Name: "文本", Meter: "characters", SaleRate: "2"},
		{Name: "合成", Meter: "kilochars", CostRate: "0.1", Currency: "CNY"},
	}}
	if err := validRules(tts, []Rule{rule}); err != nil {
		t.Fatal(err)
	}
	usage := QuoteInput{Prompt: "好🙂"}
	sum, cost, err := itemTotals(rule.Items, usage, 0)
	if err != nil || sum != 4 || cost == nil || cost.Amount != "0.1" {
		t.Fatal(sum, cost, err)
	}
	if validRules(models.PublicModel{Kind: "image"}, []Rule{rule}) == nil {
		t.Fatal("invalid model meter")
	}
	rule = Rule{Action: "inference", Unit: "token", Rate: "0", Tokens: &TokenRates{Input: "1000000", Output: "1000000"},
		Items: []ChargeItem{{Name: "请求", Meter: "request", SaleRate: "500"}}}
	budget := ExecutionInput{Kind: "agent", InputLimit: 2, OutputLimit: 3, BudgetCalls: 2}
	hold, _, err := meteredReservation(budget, Price{Rules: []Rule{rule}}, rule)
	if err != nil || hold != 1010 {
		t.Fatal(hold, err)
	}
}

func TestChargeItemThresholds(t *testing.T) {
	items := []ChargeItem{
		{Name: "长视频附加", Meter: "second", MinOutputSeconds: 16, Currency: "CNY", CostRate: "0.09", SaleRate: "3000"},
		{Name: "参考图", Meter: refImages, Included: 2, Currency: "CNY", CostRate: "0.05", SaleRate: "1000"},
	}
	for _, c := range []struct {
		seconds float64
		images  int
		sale    int64
		cost    string
	}{
		{15, 1, 0, "0"}, {15, 2, 0, "0"}, {15, 3, 1000, "0.05"}, {16, 2, 48000, "1.44"},
	} {
		sale, cost, err := itemTotals(items, QuoteInput{Parameters: map[string]any{"duration": c.seconds}}, c.images)
		if err != nil || cost == nil || cost.Amount != c.cost || sale != c.sale {
			t.Errorf("duration %v, images %d: sale=%d cost=%v err=%v", c.seconds, c.images, sale, cost, err)
		}
	}
}

func TestDraftCostItemsIncludeMarkupAtDurationBoundary(t *testing.T) {
	policy := CostPolicy{MarkupPercent: "25", CNYPerCredit: "0.03", CNYPerUSD: "7"}
	conversion, err := convertPolicy(policy, nil)
	if err != nil {
		t.Fatal(err)
	}
	items, err := markupCostItems([]ChargeItem{{Name: "长视频", Meter: "second", MinOutputSeconds: 16,
		Currency: "CNY", CostRate: "0.09"}}, conversion)
	if err != nil || len(items) != 1 || items[0].SaleRate != "3750000" || items[0].MinOutputSeconds != 16 {
		t.Fatal(items, err)
	}
}

func TestDigitalHumanRequiresFixedRequestUnit(t *testing.T) {
	model := models.PublicModel{Kind: "video", AvatarMode: "portrait-audio"}
	for _, unit := range []string{"request", "second", "kilochars", "token"} {
		valid := gateway.ValidMeterUnit(model, nil, "generation", unit)
		if valid != (unit == "request") {
			t.Fatalf("digital human pricing accepted incorrect unit %q: %t", unit, valid)
		}
	}
}

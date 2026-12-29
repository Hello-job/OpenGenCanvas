package credits

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

func TestFrozenUsageAndSupplierCost(t *testing.T) {
	p := &metering.Program{Plugin: "receipt", Formula: "usage_units * 0.25",
		Estimate: "duration * 0.4", Hold: "duration * 0.6"}
	sample := QuoteInput{Parameters: map[string]any{"duration": float64(5)}}
	f := PriceSnapshot{Expression: freezeProgram(p, sample, 0), Sales: &SalesTerms{EffectiveBPS: 12500}}
	cap := int64(3750000)
	raw, _ := json.Marshal(f)
	p.Formula = "1000"
	cost := &SupplierMeter{Rates: gateway.SupplierRates{Currency: "USD"}, Unit: "expression",
		Expression: freezeProgram(&metering.Program{Plugin: "receipt", Formula: "usage_units*0.03"},
			sample, 0)}
	data := SanitizeUsage(json.RawMessage(`{"_meters":{"usage_units":"8.5"},"secret":"ignore"}`))
	data, conflict := mergeLogUsage(data, json.RawMessage(`{"input_tokens":12}`))
	if conflict || len(data) == 0 {
		t.Fatal("failed to merge counters")
	}
	data = SanitizeUsage(data)
	if bill := cost.estimate(readTokenUsage(data)); bill == nil || bill.Amount != "0.255" {
		t.Fatal(bill)
	}
	for _, tc := range []struct{ raw, reason string }{
		{string(data), ""}, {`{"_meters":{"usage_units":"13"}}`, "meter_reservation_exceeded"},
		{`{}`, "meter_usage_unavailable"}, {`{"_meters":{"usage_units":"-2"}}`, "meter_usage_unavailable"},
	} {
		charge := ExecutionCharge{PricingStatus: "metered", Amount: &cap, PriceSnapshotJSON: string(raw),
			Usage: json.RawMessage(tc.raw)}
		_, reason := settleExecution(&charge, map[string]any{}, "")
		if reason != tc.reason {
			t.Fatalf("reason %s for %s", reason, tc.raw)
		}
		if reason == "" {
			if charge.Consumed == nil || *charge.Consumed != 2656250 {
				t.Fatalf("wrong grouped charge %+v", charge.Consumed)
			}
		} else if charge.State != "uncertain" || charge.Consumed != nil {
			t.Fatalf("unproven charge %s", tc.raw)
		}
	}
}

func TestExpressionRequestAndChatBudget(t *testing.T) {
	rule := Rule{Unit: "expression", Rate: "0", Program: &metering.Program{Plugin: "request",
		Formula: "max(1, duration + reference_seconds) * (1 + param_sound * 0.25)"}}
	in := QuoteInput{referenceMS: 1200, Parameters: map[string]any{"duration": float64(5), "sound": true}}
	n, _, _, err := standardPriceAmount(&rule, in, 0)
	if n != 8750000 || err != nil {
		t.Fatal(n, err)
	}
	rule.Program = &metering.Program{Plugin: "tokens",
		Formula: "(input_tokens + output_tokens * 3) / 1000000", Hold: "0.75"}
	chat := models.PricingDefinition{PublicModel: models.PublicModel{Kind: "chat"}}
	rule.Reserve = "1000000"
	if e := validateModelPrices(chat, []Rule{rule}); e != nil {
		t.Fatal(e)
	}
	n, err = callCeiling(ExecutionInput{Kind: "chat"}, rule)
	if n != 750000 || err != nil {
		t.Fatal(n, err)
	}
	rule.Reserve = "500000"
	if _, e := callCeiling(ExecutionInput{Kind: "chat"}, rule); e == nil {
		t.Fatal("hold exceeds limit")
	}
	if validateModelPrices(chat, []Rule{rule}) != ErrProgram {
		t.Fatal("invalid cap published")
	}
	rule.Reserve = "1000000"
	rule.Free = true
	if e := validateModelPrices(chat, []Rule{rule}); e == nil {
		t.Fatal("free override accepted")
	}
}

func TestImageReceiptPreviewRespectsPriceAndUsage(t *testing.T) {
	var def models.PricingDefinition
	for _, template := range models.Catalog() {
		if template.ID == "openai-compatible:gpt-image-2.6-sunburst" {
			def = models.PricingDefinition{PublicModel: template.PublicModel,
				UpstreamModel: template.UpstreamModel, OpenAIImage: true}
			break
		}
	}
	r := Rule{Unit: "expression", Reserve: "30000000", Program: &metering.Program{
		Plugin: "receipt", Formula: "(usage_text + usage_image + usage_output - usage_cached_text) / 1000",
	}}
	in := PricePreviewInput{Prompt: " 一只猫 ", ReferenceImageCount: 1}
	in.Parameters = map[string]any{"size": "1024x1024", "quality": "medium"}
	check := func(want string, estimated bool) {
		t.Helper()
		out, err := simulatePrice(&r, def, in, CostPolicy{})
		if err != nil || out.Estimated != estimated || (out.Amount == nil) != (want == "") ||
			out.Amount != nil && *out.Amount != want {
			t.Fatalf("expected %q estimated=%t, got %+v err=%v", want, estimated, out, err)
		}
	}
	check("2988000", true) // 3 text + 1536 reference + 1449 output
	in.Parameters["size"] = "auto"
	check("", false)
	in.Parameters["size"] = "1200x1200"
	check("", false)
	in.Parameters["size"] = "1024x1024"
	r.Program.Hold = "2"
	check("", false) // an unsupported projection must not increase the hold
	r.Program.Estimate = "1.25"
	check("1250000", true)
	in.Usage = &TokenUsage{Meters: metering.Facts{
		"usage_text": "10", "usage_image": "50", "usage_output": "300", "usage_cached_text": "4",
	}}
	check("356000", false)
	delete(in.Usage.Meters, "usage_output")
	if _, err := simulatePrice(&r, def, in, CostPolicy{}); err != ErrPricing {
		t.Fatal("an incomplete receipt must not be filled with an estimate", err)
	}
}

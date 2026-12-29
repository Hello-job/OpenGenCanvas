package httpapitest

import (
	"encoding/json"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

func testCanvasImageEstimates(t *testing.T, cs *credits.Service, admin, scopeID string,
	req func(string, string, string, any, int) *httptest.ResponseRecorder,
) {
	ctx := t.Context()
	yes := true
	newChannel := func(name string) string {
		t.Helper()
		channel, err := cs.Models.SaveConnection(ctx, "", models.ConnectionInput{
			Name: name, Provider: "openai-compatible", BaseURL: "https://example.org/v1",
			APIKey: "fixture", Enabled: &yes,
		})
		mustProvider(t, err)
		return channel.ID
	}
	primary := newChannel("Image estimates")
	secondary := newChannel("Independent image estimates")
	program := &metering.Program{Plugin: "receipt", Formula: "((usage_text-usage_cached_text)*5+" +
		"usage_cached_text*1.25+(usage_image-usage_cached_image)*8+usage_cached_image*2+usage_output*30)*280/1000000"}
	rules := []credits.Rule{
		{Action: "generation", When: map[string]any{},
			Unit: "expression", Rate: "0", Program: program, Reserve: "171000000"},
		{Action: "generation", When: map[string]any{"quality": "high"},
			Unit: "expression", Rate: "0", Program: program, Reserve: "180000000"},
	}
	var refs int
	for _, entry := range []struct{ channel, variant, name string }{
		{primary, "flare", ""},
		{primary, "sunburst", ""},
		{secondary, "flare", "Flare via second channel"},
	} {
		variant := entry.variant
		model, err := cs.Models.SaveModel(ctx, "", models.ModelInput{
			ConnectionID: entry.channel, Name: entry.name,
			TemplateID: "openai-compatible:gpt-image-2.6-" + variant, Enabled: &yes,
		})
		mustProvider(t, err)
		def, err := cs.Models.ChannelDefinition(ctx, model.ID)
		mustProvider(t, err)
		_, err = cs.Publish(ctx, admin, model.ID, credits.PriceInput{TemplateRevision: def.Revision, Rules: rules})
		mustProvider(t, err)
		listFixture(t, cs, admin, model.ID, 1)
		params := map[string]any{}
		for _, field := range def.Fields {
			params[field.Key] = field.Default
		}
		input := credits.EstimateInput{Input: credits.QuoteInput{ModelID: model.ID, ScopeID: scopeID,
			TemplateRevision: def.Revision, Parameters: params}, ReferenceCount: &refs}
		estimate := func() credits.Estimate {
			t.Helper()
			var out credits.Estimate
			decodeBillingResponse(t, req("POST", "/api/v1/credit-estimates", "owner", input, 200), &out)
			return out
		}
		if out := estimate(); out.Amount != "12171600" || out.ImageTierEstimate != "12000000" ||
			!out.Estimated || out.QuoteID != "" {
			t.Fatalf("%s empty prompt: %+v", variant, out)
		}
		input.Input.Prompt, input.BindQuote, input.DraftID = "一只猫", true, "55c30000-0000-4000-8000-000000000001"
		for _, tc := range []struct{ size, quality, amount, tier, hold string }{
			{"1024x1024", "low", "6925800", "7000000", "171000000"},
			{"1024x1024", "medium", "12175800", "12000000", "171000000"},
			{"2048x2048", "medium", "24733800", "32000000", "171000000"},
			{"2880x2880", "medium", "41113800", "52000000", "171000000"},
			{"1024x1024", "high", "14754600", "15000000", "180000000"},
			{"2048x2048", "high", "29975400", "35000000", "180000000"},
			{"2880x2880", "high", "49816200", "55000000", "180000000"},
			{"3840x2160", "high", "28026600", "52000000", "180000000"},
			{"1024x1024", "xhigh", "26229000", "26000000", "171000000"},
			{"1024x1024", "max", "59005800", "59000000", "171000000"},
			{"1024x1024", "auto", "59005800", "59000000", "171000000"},
		} {
			params["size"], params["quality"] = tc.size, tc.quality
			out := estimate()
			if out.Amount != tc.amount || out.ImageTierEstimate != tc.tier ||
				out.Reserve != tc.hold || !out.Estimated || out.ReserveOnly {
				t.Fatalf("%s %+v: %+v", variant, tc, out)
			}
			var quote credits.Quote
			mustProvider(t, cs.DB.First(&quote, "id=?", out.QuoteID).Error)
			if quote.ModelID != model.ID || strconv.FormatInt(quote.Amount, 10) != tc.hold {
				t.Fatal("the binding must retain the full hold", quote)
			}
		}
		const prices = "/api/v1/admin/credits/prices"
		var other credits.PriceModel
		read := func() credits.EstimatePluginSetting {
			t.Helper()
			var page struct{ Items []credits.PriceModel }
			decodeBillingResponse(t, req("GET", prices, "platform", nil, 200), &page)
			var found *credits.EstimatePluginSetting
			for _, row := range page.Items {
				if row.Model.ID == model.ID {
					found = row.EstimatePlugin
				}
				if row.UpstreamModel == "seedream-4.5" {
					other = row
					if row.EstimatePlugin != nil {
						t.Fatal("unexpected GPT plugin", row.Model.ID)
					}
				}
			}
			if found == nil || found.ID != "gpt-image-2.6-tiers" {
				t.Fatal("missing GPT plugin", variant)
			}
			return *found
		}
		current := read()
		if current.Version != 0 || !current.Enabled {
			t.Fatal("inherited another channel model's configuration", current)
		}
		if variant == "sunburst" || entry.channel == secondary {
			continue
		}
		policy := req("GET", "/api/v1/admin/settings/runtime-policy", "platform", nil, 200).Body.String()
		if strings.Contains(policy, "imageTiers") {
			t.Fatal("model settings leaked into runtime policy")
		}
		config := map[string]int{}
		mustProvider(t, json.Unmarshal(current.Config, &config))
		put := func(id, actor string, body map[string]any, status int) {
			t.Helper()
			req("PUT", prices+"/"+id+"/estimate-plugin", actor, body, status)
		}
		if other.Model.ID == "" {
			t.Fatal("missing reference model")
		}
		body := map[string]any{"id": current.ID, "version": current.Version, "enabled": true,
			"config": config, "templateRevision": other.Model.Revision, "priceVersion": other.Version}
		put(other.Model.ID, "platform", body, 400)
		body["templateRevision"], body["priceVersion"] = def.Revision, 1
		body["id"] = "unknown"
		put(model.ID, "platform", body, 400)
		body["id"] = current.ID
		config["highStep"] = 0
		put(model.ID, "platform", body, 400)
		config["base"], config["highStep"], config["resolutionStep"] = 10, 10, 15
		put(model.ID, "owner", body, 403)
		body["priceVersion"] = 2
		put(model.ID, "platform", body, 409)
		body["priceVersion"] = 1
		put(model.ID, "platform", body, 200)
		put(model.ID, "platform", body, 409)
		updated := read()
		if updated.Version != 1 || !updated.Enabled {
			t.Fatal("missing revision", updated)
		}
		params["size"], params["quality"] = "2048x2048", "high"
		out := estimate()
		if out.ImageTierEstimate != "40000000" || out.Amount != "29975400" || out.Reserve != "180000000" {
			t.Fatal("expected a display-only plugin change", out)
		}
		body["enabled"], body["version"] = false, updated.Version
		put(model.ID, "platform", body, 200)
		if out := estimate(); out.ImageTierEstimate != "" || out.Amount != "29975400" || out.Reserve != "180000000" {
			t.Fatal("disabling the plugin must restore the raw estimate", out)
		}
		body["enabled"], body["version"] = true, 2
		put(model.ID, "platform", body, 200)
	}
}

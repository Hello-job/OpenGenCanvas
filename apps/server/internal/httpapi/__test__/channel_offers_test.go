package httpapitest

import (
	"strings"
	"testing"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

const listingPath = "/api/v1/admin/retail/listings"

func batch(changes ...credits.ListingChange) credits.ListingBatch {
	return credits.ListingBatch{Items: changes}
}

func gatewayEndpoint(t *testing.T, request directoryRequest, ms *storefront.Service,
	model models.ModelInput) credits.ListingChange {
	t.Helper()
	var row models.Published
	decodeBillingResponse(t, request("POST", "/api/v1/admin/models", "admin", model, 200), &row)
	def, err := ms.ChannelDefinition(t.Context(), row.ID)
	mustProvider(t, err)
	if row.GatewayModelID == "" || row.GatewayModelID != def.GatewayModelID {
		t.Fatal("gateway identity missing")
	}
	return credits.ListingChange{
		ModelID:           row.ID,
		ConnectionVersion: def.ConnectionVersion,
		ChannelVersion:    def.ChannelVersion,
		TemplateRevision:  def.Revision,
		Strategy:          "manual",
	}
}
func testChannelOffers(t *testing.T, db *database.DB, request directoryRequest, ms *storefront.Service) {
	const path = listingPath
	yes := true
	var family string
	const policyPath = "/api/v1/admin/credits/pricing-policy"
	var upd credits.PolicyUpdate
	decodeBillingResponse(t, request("GET", policyPath, "admin", nil, 200), &upd)
	upd.Policy.CNYPerUSD = "7"
	upd.Policy.MarkupPercent = "20"
	var preview credits.PolicyPreview
	decodeBillingResponse(t, request("POST", policyPath+"/preview", "admin", upd, 200), &preview)
	upd.Preview = preview.Preview
	request("PUT", policyPath, "admin", upd, 200)
	media := func(id string) *models.CustomMedia {
		return &models.CustomMedia{Protocol: "manifest", UpstreamModel: id, Source: "offer-fixture",
			PromptLimit: 1000,
			Parameters:  []models.CustomMediaParameter{},
			Manifest: &models.Manifest{Version: 1, SubmitPath: "/draw",
				ModelField: "model", PromptField: "prompt", ResultPath: "data.0.url"}}
	}
	var connection models.Connection
	for i, rate := range []string{"2000000", "5000000"} {
		channel := []string{"渠道甲", "渠道乙"}[i]
		decodeBillingResponse(t, request("POST", "/api/v1/admin/connections", "admin",
			models.ConnectionInput{Name: channel, Provider: "openai-compatible",
				BaseURL: []string{"https://first.example/v1", "https://second.example/v1"}[i],
				APIKey:  fixtureDirectoryKey, Enabled: &yes}, 200), &connection)
		in := gatewayEndpoint(
			t,
			request,
			ms,
			models.ModelInput{Name: "同款绘图", ConnectionID: connection.ID, TemplateID: "custom:image",
				GatewayModelID: family, CustomMedia: media("same-image"), Enabled: &yes},
		)
		def, err := ms.ChannelDefinition(t.Context(), in.ModelID)
		mustProvider(t, err)
		if i == 0 {
			family = def.GatewayModelID
		} else if family != def.GatewayModelID {
			t.Fatal("explicit gateway binding lost")
		}
		revisionURL := "/api/v1/admin/credits/prices/" + in.ModelID + "/revision"
		request("GET", revisionURL, "user", nil, 403)
		var revision struct {
			TemplateRevision string `json:"templateRevision"`
		}
		decodeBillingResponse(t, request("GET", revisionURL, "admin", nil, 200), &revision)
		if revision.TemplateRevision != "" {
			t.Fatal("unpriced model reported a price")
		}
		in.Rules = []credits.Rule{{Action: "generation", Unit: "request", Rate: rate, When: map[string]any{}}}
		var cost gateway.Procurement
		if i == 0 {
			request("POST", path, "user", batch(in), 403)
			stale := in
			stale.ConnectionVersion++
			request("POST", path, "admin", batch(stale), 409)
			in.Rules[0].Rate = "0"
			request("POST", path, "admin", batch(in), 400)
			in.Rules[0].Rate = rate
			request(
				"POST",
				path,
				"admin",
				map[string]any{"items": []any{map[string]any{"modelId": in.ModelID, "apiKey": "forbidden"}}},
				400,
			)
			input := gateway.ProcurementInput{TemplateRevision: def.Revision,
				Tiers: []gateway.ProcurementTier{{Action: "generation", Unit: "request",
					When: map[string]any{}, Cost: gateway.SupplierRates{Currency: "BAD", Rate: "0.145"}}}}
			url := "/api/v1/admin/gateway/procurement/" + in.ModelID
			request("PUT", url, "admin", input, 400)
			input.Tiers[0].Cost.Currency = "USD"
			request("PUT", url, "admin", map[string]any{"version": 0, "templateRevision": def.Revision,
				"tiers": []any{map[string]any{"action": "generation", "when": map[string]any{}, "unit": "request",
					"cost": input.Tiers[0].Cost, "items": []any{map[string]any{"name": "extra",
						"meter": "request", "currency": "USD", "costRate": "0.01", "saleRate": "100"}}}}}, 400)
			decodeBillingResponse(t, request("PUT", url, "admin", input, 200), &cost)
			request("POST", path, "admin", batch(in), 409)
			in.CostVersion = 1
			policy, err := (&credits.Service{DB: db.ORM, Models: ms}).PricingPolicy(t.Context(), "dir-admin")
			mustProvider(t, err)
			global := in
			global.Strategy = "global"
			global.Rules = nil
			global.PolicyVersion = policy.Version
			request("POST", path+"/preview", "admin", batch(global), 200)
			global.PolicyVersion++
			request("POST", path, "admin", batch(global), 409)
		}
		request("POST", path+"/preview", "admin", batch(in), 200)
		if _, err := ms.ResolveMediaIntent(
			t.Context(),
			in.ModelID,
			in.TemplateRevision,
			models.RouteIntent{Action: "generation"},
			false,
		); err == nil {
			t.Fatal("unlisted endpoint dispatched")
		}
		var count int64
		mustProvider(t, db.ORM.Table("model_price_books").Where("model_id=?", in.ModelID).Count(&count).Error)
		if count != 0 {
			t.Fatal("preview committed a price")
		}
		request("POST", path, "admin", batch(in), 200)
		request("POST", path, "admin", batch(in), 409)
		decodeBillingResponse(t, request("GET", revisionURL, "admin", nil, 200), &revision)
		if revision.TemplateRevision != in.TemplateRevision {
			t.Fatal("trial price revision mismatch")
		}
		var book credits.Book
		mustProvider(t, db.ORM.First(&book, "model_id=?", in.ModelID).Error)
		if book.Version != 1 || book.RevisionID == nil {
			t.Fatal("missing retail price")
		}
		const gatewayURL = "/api/v1/admin/gateway/catalog"
		request("GET", gatewayURL, "user", nil, 403)
		supply := request("GET", gatewayURL, "admin", nil, 200).Body.String()
		if !strings.Contains(supply, in.ModelID) || strings.Contains(supply, `"price":`) ||
			strings.Contains(supply, `"listed":`) ||
			strings.Contains(supply, fixtureDirectoryKey) {
			t.Fatal("gateway catalog leaks credentials or business configuration")
		}
		resp := request("GET", "/api/v1/models", "user", nil, 200)
		for _, private := range []string{"offer-fixture", "0.145", "first.example", "second.example"} {
			if strings.Contains(resp.Body.String(), private) {
				t.Fatalf("public offer leaks %s", private)
			}
		}
		var list struct{ Models []models.PublicModel }
		decodeBillingResponse(t, resp, &list)
		seen := 0
		matched := false
		for _, m := range list.Models {
			if m.Name != "同款绘图" {
				continue
			}
			seen++
			if m.ID != in.ModelID {
				continue
			}
			matched = true
			ex, err := ms.ResolveMediaIntent(t.Context(), m.ID, m.Revision,
				models.RouteIntent{Action: "generation", Parameters: map[string]any{}}, false)
			mustProvider(t, err)
			if ex.ConnectionID != connection.ID || ex.UpstreamModel != "same-image" || len(ex.Alternatives) != 0 {
				t.Fatal("direct offer escaped the selected channel")
			}
			frozen, err := credits.FreezeSelectionTx(db.ORM, m.ID, m.Revision, ex.Route)
			mustProvider(t, err)
			if frozen.Price == nil || frozen.Price.ID != *book.RevisionID || frozen.Channel == nil ||
				frozen.Channel.Route.ProcurementID != cost.ID {
				t.Fatal("execution did not pin both pricing versions")
			}
			if m.GatewayModelID != family || m.ChannelLabel != channel || len(m.PriceTiers) != 1 ||
				m.PriceTiers[0].Amount != rate {
				t.Fatalf("unexpected public price: channel=%s tiers=%+v", m.ChannelLabel, m.PriceTiers)
			}
			zero := 0
			var estimate credits.Estimate
			decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "user",
				credits.EstimateInput{ReferenceCount: &zero,
					Input: credits.QuoteInput{ScopeID: "personal:dir-user", ModelID: m.ID, TemplateRevision: m.Revision,
						Prompt: "test", Parameters: map[string]any{}}}, 200), &estimate)
			if estimate.Amount != rate {
				t.Fatalf("wrong estimate %s for %s", estimate.Amount, channel)
			}
		}
		if !matched || seen != i+1 {
			t.Fatalf("got %d selectable offers", seen)
		}
	}
	window, output, alias := 16384, 1024, "relay-llm"
	chat := gatewayEndpoint(
		t,
		request,
		ms,
		models.ModelInput{Name: "推理", ConnectionID: connection.ID, TemplateID: models.ChatTemplateID,
			UpstreamModel: &alias, Enabled: &yes,
			ChatConfig: &models.ChatConfig{CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens",
				ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture",
				AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default", IncludeUsage: true}},
	)
	for _, action := range []string{"inference", "compaction", "memory_extraction"} {
		chat.Rules = append(chat.Rules, credits.Rule{Action: action, Unit: "token", Rate: "0",
			Tokens: &credits.TokenRates{Input: "1200000", Output: "6400000"}})
	}
	request("POST", path, "admin", batch(chat), 200)
	var pending []credits.ListingChange
	for kind, unit := range map[string]string{"video": "second", "audio": "kilochars"} {
		config := media("relay-" + kind)
		if kind == "audio" {
			config.AudioMode = "tts"
		} else {
			config.Parameters = []models.CustomMediaParameter{{Key: "duration", Target: "seconds",
				Label: "时长", Values: []any{5, 10}, Default: 5}}
		}
		input := gatewayEndpoint(
			t,
			request,
			ms,
			models.ModelInput{Name: "示例 " + kind, ConnectionID: connection.ID, TemplateID: "custom:" + kind,
				CustomMedia: config, Enabled: &yes},
		)
		input.Rules = []credits.Rule{{Action: "generation", Unit: unit, Rate: "350000"}}
		if kind == "video" {
			input.Rules[0].When = map[string]any{"duration": 5}
			request("POST", path, "admin", batch(input), 409)
			input.Rules[0].When = nil
		}
		pending = append(pending, input)
	}
	if pending[0].ModelID > pending[1].ModelID {
		pending[0], pending[1] = pending[1], pending[0]
	}
	stale := pending[1]
	stale.TemplateRevision += "changed"
	request("POST", path, "admin", batch(pending[0], stale), 409)
	request("POST", path, "admin", batch(pending[0], pending[0]), 400)
	for _, table := range []string{"retail_listings", "model_price_books", "model_price_revisions"} {
		var n int64
		mustProvider(t, db.ORM.Table(table).Where("model_id=?", pending[0].ModelID).Count(&n).Error)
		if n != 0 {
			t.Fatal("partial write in " + table)
		}
	}
	request("POST", path+"/preview", "admin", batch(pending...), 200)
	request("POST", path, "admin", batch(pending...), 200)
	testDynamicChannel(t, ms, request, connection, media("variable-video"))
	testMissingProcurement(t, db, request, ms, connection, media("sale-only"))
	assertEstimateReadOnly(t, db)
}

func testMissingProcurement(t *testing.T, db *database.DB, request directoryRequest, ms *storefront.Service,
	conn models.Connection, media *models.CustomMedia,
) {
	enabled := true
	var row models.Published
	decodeBillingResponse(t, request("POST", "/api/v1/admin/models", "admin", models.ModelInput{
		ConnectionID: conn.ID, Name: "Sale only", TemplateID: "custom:image", CustomMedia: media,
		Enabled: &enabled,
	}, 200), &row)
	def, err := ms.ChannelDefinition(t.Context(), row.ID)
	mustProvider(t, err)
	request("PUT", "/api/v1/admin/credits/prices/"+row.ID, "admin", credits.PriceInput{
		TemplateRevision: def.Revision, Rules: []credits.Rule{{
			Action: "generation", Unit: "request", Rate: "4200000",
			Cost: &gateway.SupplierRates{Currency: "CNY", Rate: "0.25"},
		}},
	}, 200)
	listing := credits.ListingChange{
		ModelID:           row.ID,
		ChannelVersion:    def.ChannelVersion,
		ConnectionVersion: def.ConnectionVersion,
		TemplateRevision:  def.Revision,
		PriceVersion:      1,
		Strategy:          "existing",
	}
	request("POST", listingPath, "admin", batch(listing), 200)
	intent := models.RouteIntent{Action: "generation", Parameters: map[string]any{}}
	ex, err := ms.ResolveMediaIntent(t.Context(), row.ID, def.Revision, intent, false)
	mustProvider(t, err)
	for _, route := range []storefront.RouteSelection{ex.Route, {}} {
		frozen, err := credits.FreezeSelectionTx(db.ORM, row.ID, def.Revision, route)
		mustProvider(t, err)
		if frozen.Price == nil || frozen.Channel == nil || frozen.Channel.Cost != nil {
			t.Fatal("retail markup inputs must never count as procurement")
		}
	}
	listing.Strategy = "withdraw"
	listing.ListingVersion = 1
	request("POST", listingPath, "admin", batch(listing), 200)
	request("POST", listingPath, "admin", batch(listing), 409)
	if _, err := ms.ResolveMediaIntent(t.Context(), row.ID, def.Revision, intent, false); err == nil {
		t.Fatal("withdrawal did not block execution")
	}
	current, err := ms.ChannelDefinition(t.Context(), row.ID)
	mustProvider(t, err)
	if !current.CanGenerate || current.ChannelVersion != def.ChannelVersion {
		t.Fatal("retail changed gateway configuration")
	}

}

func testDynamicChannel(t *testing.T, ms *storefront.Service, request directoryRequest, connection models.Connection,
	media *models.CustomMedia) {
	const path = listingPath
	yes := true
	media.Parameters = []models.CustomMediaParameter{{Key: "duration", Target: "seconds", Label: "时长",
		Values: []any{5, 10}, Default: 5}}
	media.Manifest.Meters = []metering.Field{{Key: "usage_units", Path: "data.charge", Unit: "credit"}}
	sale := &metering.Program{Plugin: "receipt", Formula: "usage_missing", Estimate: "duration * 0.4",
		Hold: "duration * 0.6"}
	input := gatewayEndpoint(t, request, ms, models.ModelInput{Name: "动态视频", ConnectionID: connection.ID,
		TemplateID: "custom:video", CustomMedia: media, Enabled: &yes})
	input.Rules = []credits.Rule{{Action: "generation", Unit: "expression", Rate: "0",
		Reserve: "6000000", Program: sale}}
	cost := gateway.ProcurementInput{TemplateRevision: input.TemplateRevision,
		Tiers: []gateway.ProcurementTier{{Action: "generation", Unit: "expression",
			When: map[string]any{}, Cost: gateway.SupplierRates{Currency: "USD"},
			Program: &metering.Program{Plugin: "receipt", Formula: "usage_units * 0.03"}}}}
	request("PUT", "/api/v1/admin/gateway/procurement/"+input.ModelID, "admin", cost, 200)
	input.CostVersion = 1
	request("POST", path, "admin", batch(input), 400)
	sale.Formula = "usage_units * 0.25"
	request("POST", path+"/preview", "admin", batch(input), 200)
	request("POST", path, "admin", batch(input), 200)
	previewPath := "/api/v1/admin/credits/prices/" + input.ModelID + "/preview"
	in := credits.PricePreviewInput{PriceSample: credits.PriceSample{TemplateRevision: input.TemplateRevision,
		Parameters: map[string]any{"duration": 5}}, Rules: input.Rules, Action: "generation"}
	check := func(want string, exceeds bool) {
		t.Helper()
		var out credits.PricePreview
		decodeBillingResponse(t, request("POST", previewPath, "admin", in, 200), &out)
		if out.Amount == nil || *out.Amount != want || out.Reserve != "3000000" || out.ExceedsReserve != exceeds {
			t.Fatalf("unexpected calculation: %+v", out)
		}
		if want == "2125000" && (out.SupplierEstimate == nil || out.SupplierEstimate.Amount != "0.255") {
			t.Fatalf("independent cost missing: %+v", out.SupplierEstimate)
		}
	}
	check("2000000", false)
	in.Usage = &credits.TokenUsage{Meters: metering.Facts{"usage_units": "8.5"}}
	check("2125000", false)
	in.Usage.Meters["usage_units"] = "13"
	check("3250000", true)
}

// Tests that need a user-selectable endpoint must explicitly publish it, even in shadow mode.
func listFixture(t *testing.T, svc *credits.Service, actor, id string, priceVersion int64) {
	t.Helper()
	def, err := svc.Models.ChannelDefinition(t.Context(), id)
	mustProvider(t, err)
	change := credits.ListingChange{
		ModelID:           id,
		ChannelVersion:    def.ChannelVersion,
		ConnectionVersion: def.ConnectionVersion,
		TemplateRevision:  def.Revision,
		PriceVersion:      priceVersion,
		Strategy:          "existing",
	}
	if priceVersion == 0 {
		change.Strategy = "manual"
		action := "generation"
		if def.Kind == "chat" {
			action = "inference"
		}
		change.Rules = []credits.Rule{{Action: action, Unit: "request", Rate: "2000", When: map[string]any{}}}
	}
	_, err = svc.ChangeListings(t.Context(), actor, batch(change), false)
	mustProvider(t, err)
}

// Scenario accounts exercise ordinary user permissions. Only a separate admin can list models.
func publishScenarioModel(t *testing.T, ms *storefront.Service, id string) {
	t.Helper()
	const actor = "scenario-publisher"
	mustProvider(t, ms.DB.Where("id = ?", actor).FirstOrCreate(&auth.User{
		ID: actor, Email: actor + "@example.test", Role: "admin", PasswordHash: "fixture",
	}).Error)
	svc := &credits.Service{DB: ms.DB, Models: ms}
	items, err := svc.Prices(t.Context(), actor)
	mustProvider(t, err)
	for _, item := range items {
		if item.Model.ID != id {
			continue
		}
		change := scenarioListing(item)
		change.Strategy = "manual"
		for _, a := range gateway.BillableActions(item.Model) {
			change.Rules = append(change.Rules, credits.Rule{
				Action: a, Unit: "request", Rate: "2000", When: map[string]any{},
			})
		}
		_, err = svc.ChangeListings(t.Context(), actor, batch(change), false)
		mustProvider(t, err)
		return
	}
	t.Fatalf("missing gateway endpoint %s", id)
}

func scenarioListing(item credits.PriceModel) credits.ListingChange {
	change := credits.ListingChange{
		ModelID: item.Model.ID, TemplateRevision: item.Model.Revision,
		ChannelVersion: item.ChannelVersion, ConnectionVersion: item.ConnectionVersion,
		PriceVersion: item.Version, ListingVersion: item.ListingVersion, Strategy: "existing",
	}
	if item.Procurement != nil {
		change.CostVersion = item.Procurement.Version
	}
	return change
}

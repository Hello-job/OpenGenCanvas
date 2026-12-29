package httpapitest

import (
	"reflect"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func testArchivePresentation(t *testing.T, request directoryRequest) {
	const admin = "/api/v1/admin/"
	const archive = admin + "credits/channel-archive/"
	const endpoint = "https://archive-presentation.example/v1"
	disabled := false
	var target models.Connection
	decodeBillingResponse(t, request("POST", admin+"connections", "admin", models.ConnectionInput{
		Name: "archive presentation target", Provider: "apimart", BaseURL: endpoint,
		APIKey: fixtureDirectoryKey, Enabled: &disabled}, 200), &target)
	var binding models.Published
	decodeBillingResponse(t, request("POST", admin+"models", "admin", models.ModelInput{ConnectionID: target.ID,
		Enabled: &disabled, TemplateID: "apimart:seedream-4.0", Name: "presentation fixture"}, 200), &binding)
	description, icon := "原描述", "seed"
	request("PUT", admin+"models/"+binding.ID+"/tags", "admin", models.ChannelPresentationInput{
		Version: binding.Version, Tags: []string{"原标签"}, Icon: &icon, Description: &description}, 204)
	export := func(id string) credits.ChannelArchive {
		var file credits.ChannelArchive
		decodeBillingResponse(t, request("POST", archive+"export", "admin",
			map[string]any{"ids": []string{id}}, 200), &file)
		return file
	}
	before, file := export(target.ID), export(target.ID)
	bundle := &file.Channels[0].Bundle
	position, modelPosition := 2, 13
	bundle.SortOrder, bundle.Models[0].SortOrder = &position, &modelPosition
	bundle.Models[0].Presentation = &models.TransferPresentation{
		Tags: []string{"已迁移"}, Icon: "gemini", Description: "迁移描述"}
	in := credits.ArchiveImport{Archive: file, Targets: []credits.ArchiveDestination{{Target: target.ID}}}
	check := func(want credits.ChannelArchive) {
		t.Helper()
		if got := export(target.ID); !reflect.DeepEqual(got, want) {
			t.Fatalf("layout did not round-trip\ngot: %+v\nwant: %+v", got.Channels[0].Bundle, want.Channels[0].Bundle)
		}
	}
	var plan credits.ArchivePlan
	decodeBillingResponse(t, request("POST", archive+"import", "admin", in, 200), &plan)
	if len(plan.ChannelOrders) != 1 || plan.ChannelOrders[0].Previous == nil ||
		*plan.ChannelOrders[0].Previous != target.SortOrder || plan.ChannelOrders[0].Imported != position ||
		!reflect.DeepEqual(plan.Changes[0].Before, &before.Channels[0].Bundle.Models[0]) {
		t.Fatal("preview omitted layout changes", plan)
	}
	check(before)
	in.Preview = plan.Preview
	request("POST", archive+"import", "admin", in, 200)
	check(file)
	batch, _, _ := strings.Cut(plan.Preview, ".")
	request("POST", archive+batch+"/restore", "user", nil, 403)
	request("POST", archive+batch+"/restore", "admin", nil, 200)
	check(before)
	// A pre-presentation archive updates the binding without clearing target metadata.
	bundle.SortOrder, bundle.Models[0].SortOrder, bundle.Models[0].Presentation = nil, nil, nil
	in.Preview = ""
	decodeBillingResponse(t, request("POST", archive+"import", "admin", in, 200), &plan)
	in.Preview = plan.Preview
	request("POST", archive+"import", "admin", in, 200)
	check(before)
}

func testCopyPricing(t *testing.T, db *database.DB, request directoryRequest) {
	const admin = "/api/v1/admin/"
	const transfer = admin + "channel-transfer"
	const prices = admin + "credits/prices"
	read := func(channel string) credits.PriceModel {
		var list struct{ Items []credits.PriceModel }
		decodeBillingResponse(t, request("GET", prices, "admin", nil, 200), &list)
		for _, item := range list.Items {
			if item.ConnectionID == channel {
				return item
			}
		}
		t.Fatal("missing model")
		return credits.PriceModel{}
	}
	enabled := false
	input := models.ConnectionInput{Name: "local price source", Provider: "apimart",
		BaseURL: "https://provider.example/v1",
		APIKey:  fixtureDirectoryKey, Enabled: &enabled}
	var source models.Connection
	decodeBillingResponse(t, request("POST", admin+"connections", "admin", input, 200), &source)
	request("POST", admin+"models", "admin", models.ModelInput{ConnectionID: source.ID, Enabled: &enabled,
		TemplateID: "apimart:seedream-4.0", Name: "price source"}, 200)
	m := read(source.ID)
	sale := credits.PriceInput{TemplateRevision: m.Model.Revision, Rules: []credits.Rule{
		{Action: "generation", Unit: "request", Rate: "1000001", When: map[string]any{}},
	}}
	request("PUT", prices+"/"+m.Model.ID, "admin", sale, 200)
	cost := gateway.ProcurementInput{TemplateRevision: m.Model.Revision, Tiers: []gateway.ProcurementTier{
		{Action: "generation", Unit: "request", When: map[string]any{},
			Cost: gateway.SupplierRates{Currency: "CNY", Rate: "0.2"}},
	}}
	request("PUT", admin+"gateway/procurement/"+m.Model.ID, "admin", cost, 200)
	mustProvider(t, db.ORM.Exec(`INSERT INTO model_supplier_cost_drafts
 (model_id,template_revision,connection_id,connection_version,tiers)
 VALUES (?,?,?,?,'[{"action":"generation","when":{},"unit":"request","cost":{"currency":"CNY","rate":"0.25"}}]')`,
		m.Model.ID, m.Model.Revision, source.ID, source.Version).Error)
	var export struct {
		Bundle models.ChannelBundle
		Hash   string
	}
	decodeBillingResponse(t, request("GET", admin+"connections/"+source.ID+"/export", "admin", nil, 200), &export)
	export.Bundle.Name = "local price copy"
	in := storefront.TransferInput{Bundle: export.Bundle, CopyPricing: true}
	request("POST", transfer, "user", in, 403)
	request("POST", transfer, "admin", in, 400)
	in.SourceID, in.SourceHash = source.ID, export.Hash
	preview := func() string {
		var p storefront.TransferPlan
		in.Preview = ""
		decodeBillingResponse(t, request("POST", transfer, "admin", in, 200), &p)
		if p.Pricing == nil || *p.Pricing != (storefront.PricingCopy{Sales: 1, Procurement: 1, Drafts: 1}) {
			t.Fatal(p)
		}
		return p.Preview
	}
	in.Preview = preview()
	in.APIKey = "fresh-key"
	sale.Version = 1
	sale.Rules[0].Rate = "2000001"
	request("PUT", prices+"/"+m.Model.ID, "admin", sale, 200)
	request("POST", transfer, "admin", in, 409)
	var count int64
	mustProvider(t, db.ORM.Model(&models.Connection{}).Where("name=?", export.Bundle.Name).Count(&count).Error)
	if count != 0 {
		t.Fatal("preview or stale copy committed")
	}
	in.Preview = preview()
	var p storefront.TransferPlan
	decodeBillingResponse(t, request("POST", transfer, "admin", in, 200), &p)
	copied, old := read(p.CreatedID), read(source.ID)
	if copied.Enabled || copied.Price == nil || copied.Price.ID == old.Price.ID || copied.Price.Version != 1 ||
		copied.Price.Rules[0].Rate != "2000001" || copied.Procurement == nil ||
		copied.Procurement.ID == old.Procurement.ID ||
		copied.Procurement.Tiers[0].Cost.Rate != "0.2" || !copied.DraftCopied || len(copied.DraftCosts) != 1 {
		t.Fatal("incomplete independent price copy")
	}
	enabled = true
	input.Name, input.Version, input.APIKey = export.Bundle.Name, 1, ""
	request("PUT", admin+"connections/"+p.CreatedID, "admin", input, 200)
	testArchive(t, request, source.ID, p.CreatedID, read)
	if !read(p.CreatedID).DraftCopied {
		t.Fatal("enabling discarded the copied draft")
	}
}

func testArchive(t *testing.T, request directoryRequest, source, target string, read func(string) credits.PriceModel) {
	const base = "/api/v1/admin/credits/channel-archive/"
	input := map[string]any{"ids": []string{source, target}, "includePricing": true}
	request("POST", base+"export", "user", input, 403)
	var file credits.ChannelArchive
	decodeBillingResponse(t, request("POST", base+"export", "admin", input, 200), &file)
	if len(file.Channels) != 2 || len(file.Channels[0].Prices) != 1 || file.Channels[0].Prices[0].Procurement == nil {
		t.Fatal("archive prices missing")
	}
	file.Channels[0].Bundle.Name = "archive new"
	file.Channels[1].Prices[0].Rules[0].Rate = "3000001"
	in := credits.ArchiveImport{Archive: file, IncludePricing: true,
		Targets: []credits.ArchiveDestination{{Key: fixtureDirectoryKey}, {Target: target}}}
	request("POST", base+"import", "user", in, 403)
	send := func(status int) credits.ArchivePlan {
		var p credits.ArchivePlan
		data := request("POST", base+"import", "admin", in, status)
		if status == 200 {
			decodeBillingResponse(t, data, &p)
		}
		return p
	}
	p := send(200)
	if len(p.IDs) != 0 || len(p.Changes) != 2 || p.Changes[1].Before == nil || p.Changes[1].OldPrice == nil {
		t.Fatal("preview incomplete")
	}
	in.Preview = p.Preview
	file.Channels[1].Prices[0].Rules[0].Rate = "4000001"
	send(409)
	if read(target).Price.Version != 1 {
		t.Fatal("stale merge committed")
	}
	file.Channels[1].Prices[0].Rules[0].Rate = "3000001"
	p = send(200)
	if len(p.IDs) != 2 || p.IDs[1] != target || read(p.IDs[0]).Price.Version != 1 || read(target).Price.Version != 2 ||
		read(target).Price.Rules[0].Rate != "3000001" || read(target).Procurement.Version != 2 {
		t.Fatal("incorrect archive merge")
	}
	send(409)
	request("GET", base+"history", "user", nil, 403)
	history := func() credits.ArchiveHistory {
		var rows []credits.ArchiveHistory
		decodeBillingResponse(t, request("GET", base+"history", "admin", nil, 200), &rows)
		if len(rows) == 0 {
			t.Fatal("missing archive history")
		}
		return rows[0]
	}
	restore := func(id string) string { return base + id + "/restore" }
	batch := history()
	if batch.ActorID != "dir-admin" || len(batch.Models) != 2 || batch.RestoredAt != nil {
		t.Fatal("incomplete import audit")
	}
	request("POST", restore(batch.ID), "user", nil, 403)
	request("POST", restore(batch.ID), "admin", nil, 200)
	request("POST", restore(batch.ID), "admin", nil, 409)
	after := read(target)
	if after.Price.Version != 3 || after.Price.Rules[0].Rate != "2000001" || after.Procurement.Version != 3 ||
		history().RestoredBy != "dir-admin" {
		t.Fatal("missing restored price or audit")
	}
	const admin = "/api/v1/admin/"
	var all struct{ Models []models.Published }
	decodeBillingResponse(t, request("GET", admin+"models", "admin", nil, 200), &all)
	for _, r := range all.Models {
		if r.ConnectionID == p.IDs[0] {
			t.Fatal("new binding was not archived")
		}
	}
	// A matching enabled binding with no price and no procurement must return to that exact state.
	enabled := true
	var blank models.Connection
	decodeBillingResponse(t, request("POST", admin+"connections", "admin", models.ConnectionInput{
		Name: "unpriced", Provider: "apimart", BaseURL: "https://provider.example/v1", APIKey: fixtureDirectoryKey,
		Enabled: &enabled}, 200), &blank)
	request("POST", admin+"models", "admin", models.ModelInput{ConnectionID: blank.ID, Enabled: &enabled,
		TemplateID: "apimart:seedream-4.0", Name: "price source"}, 200)
	in.Archive.Channels = file.Channels[:1]
	in.Targets = []credits.ArchiveDestination{{Target: blank.ID}}
	in.Preview = ""
	in.Preview = send(200).Preview
	send(409)
	in.DisableMatched = true
	send(200)
	request("POST", restore(history().ID), "admin", nil, 200)
	none := read(blank.ID)
	if !none.Enabled || none.Price != nil || none.Procurement == nil || len(none.Procurement.Tiers) != 0 ||
		none.Procurement.Version != 2 || none.Version != 2 {
		t.Fatal("restore did not return to unknown procurement, unpriced and enabled")
	}
	preview := credits.ConnectionPricePlan{ConnectionVersion: blank.Version,
		Policy: credits.CostPolicy{MarkupPercent: "50", CNYPerCredit: "0.05", CNYPerUSD: "7", PriceCurrency: "CNY"},
		Models: []credits.ConnectionCostPlan{{Model: none.Model.ID, Version: none.Version,
			TemplateRevision: none.Model.Revision,
			Tiers:            []credits.CostTier{directoryTier("0.03")}}}}
	request("POST", admin+"credits/connection-prices/"+blank.ID+"/preview", "admin", preview, 200)
	// A later price edit prevents restoring any part of this batch.
	in.Preview = ""
	in.Preview = send(200).Preview
	send(200)
	changed := read(blank.ID)
	request("PUT", admin+"credits/prices/"+changed.Model.ID, "admin", credits.PriceInput{Version: changed.Version,
		TemplateRevision: changed.Model.Revision, Rules: changed.Price.Rules}, 200)
	request("POST", restore(history().ID), "admin", nil, 409)
	if history().RestoredAt != nil || read(blank.ID).Enabled {
		t.Fatal("stale restore committed")
	}

	in.Targets = []credits.ArchiveDestination{{Key: fixtureDirectoryKey}}
	in.Archive.Channels[0].Bundle.Name = "single-use preview"
	in.Preview = ""
	in.Preview = send(200).Preview
	send(200)
	send(409)
	testArchiveChat(t, request, read)
}
func testArchiveChat(t *testing.T, request directoryRequest, read func(string) credits.PriceModel) {
	const admin = "/api/v1/admin/"
	const base = admin + "credits/channel-archive/"
	enabled := true
	var conn models.Connection
	decodeBillingResponse(t, request("POST", admin+"connections", "admin", models.ConnectionInput{Name: "restore chat",
		Provider: "openai-compatible", BaseURL: "https://provider.example/v1",
		APIKey: fixtureDirectoryKey, Enabled: &enabled}, 200), &conn)
	original, changed, window, output := "original", 16384, 8192, 512
	request("POST", admin+"models", "admin", models.ModelInput{Name: "chat", TemplateID: models.ChatTemplateID,
		ConnectionID: conn.ID, Enabled: &enabled, UpstreamModel: &original, ChatConfig: &models.ChatConfig{
			CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens",
			ContextWindow: &window, MaxOutputTokens: &output,
			CapabilitySource: "fixture", AllowedReasoningEfforts: []string{},
			ReasoningEffort: "provider-default"}}, 200)
	old := read(conn.ID)
	request("PUT", admin+"credits/prices/"+old.Model.ID, "admin", credits.PriceInput{
		TemplateRevision: old.Model.Revision,
		Rules:            []credits.Rule{{Unit: "request", Rate: "123456"}}}, 200)
	var file credits.ChannelArchive
	decodeBillingResponse(t, request("POST", base+"export", "admin",
		map[string]any{"ids": []string{conn.ID}}, 200), &file)
	file.Channels[0].Bundle.Models[0].ChatConfig.ContextWindow = &changed
	in := credits.ArchiveImport{Archive: file, DisableMatched: true,
		Targets: []credits.ArchiveDestination{{Target: conn.ID}}}
	var plan credits.ArchivePlan
	decodeBillingResponse(t, request("POST", base+"import", "admin", in, 200), &plan)
	in.Preview = plan.Preview
	request("POST", base+"import", "admin", in, 200)
	if read(conn.ID).Model.Revision == old.Model.Revision {
		t.Fatal("wrong imported chat model")
	}
	var rows []credits.ArchiveHistory
	decodeBillingResponse(t, request("GET", base+"history", "admin", nil, 200), &rows)
	request("POST", base+rows[0].ID+"/restore", "admin", nil, 200)
	restored := read(conn.ID)
	if !restored.Enabled || restored.UpstreamModel != original || restored.Model.Revision == old.Model.Revision ||
		restored.Price.TemplateRevision != restored.Model.Revision || restored.Price.Rules[0].Rate != "123456" {
		t.Fatal("chat restore did not rebind the pre-import price")
	}
}

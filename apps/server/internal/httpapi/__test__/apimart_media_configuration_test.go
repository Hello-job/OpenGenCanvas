package httpapitest

import (
	"encoding/json"
	"os"
	"testing"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
)

func testAPIMartMediaDraft(t *testing.T, db *database.DB, request directoryRequest) {
	t.Helper()
	const admin = "/api/v1/admin/"
	const importPath = admin + "credits/channel-archive/import"
	raw, err := os.ReadFile("../../../../../docs/configuration/apimart-media.json")
	mustProvider(t, err)
	var archive credits.ChannelArchive
	mustProvider(t, json.Unmarshal(raw, &archive))
	in := credits.ArchiveImport{Archive: archive, IncludePricing: true, Targets: []credits.ArchiveDestination{{}}}
	request("POST", importPath, "user", in, 403)
	var preview credits.ArchivePlan
	decodeBillingResponse(t, request("POST", importPath, "admin", in, 200), &preview)
	if len(preview.Changes) != 4 || len(preview.IDs) != 0 {
		t.Fatal(preview)
	}
	in.Preview = preview.Preview
	rule := &in.Archive.Channels[0].Prices[3].Rules[0]
	rate := rule.Rate
	rule.Rate = "invalid"
	request("POST", importPath, "admin", in, 400)
	rule.Rate = rate
	var count int64
	bundle := in.Archive.Channels[0].Bundle
	mustProvider(t, db.ORM.Model(&models.Connection{}).Where("name = ?", bundle.Name).Count(&count).Error)
	if count != 0 {
		t.Fatal("preview or failed import left a connection")
	}
	var applied credits.ArchivePlan
	decodeBillingResponse(t, request("POST", importPath, "admin", in, 200), &applied)
	if len(applied.IDs) != 1 {
		t.Fatal(applied)
	}
	id := applied.IDs[0]
	path := admin + "connections/" + id
	enabled := true
	edit := models.ConnectionInput{
		Name: bundle.Name, Provider: bundle.Provider, BaseURL: bundle.BaseURL, Version: 1, Enabled: &enabled,
	}
	request("PUT", path, "admin", edit, 400)
	var list struct{ Items []credits.PriceModel }
	decodeBillingResponse(t, request("GET", admin+"credits/prices", "admin", nil, 200), &list)
	priced := 0
	for _, item := range list.Items {
		if item.ConnectionID != id {
			continue
		}
		if item.Enabled || item.Price == nil || item.Procurement == nil ||
			len(item.Price.Rules) != len(item.Procurement.Tiers) {
			t.Fatal("missing draft pricing", item.Model.Name)
		}
		for _, saved := range item.Price.Rules {
			params := map[string]any{}
			for _, field := range item.Model.Fields {
				params[field.Key] = field.Default
			}
			for key, value := range saved.When {
				params[key] = value
			}
			preview := credits.PricePreviewInput{Action: "generation", Rules: item.Price.Rules,
				PriceSample: credits.PriceSample{TemplateRevision: item.Model.Revision, Parameters: params}}
			var estimate credits.PricePreview
			decodeBillingResponse(t, request("POST", admin+"credits/prices/"+item.Model.ID+"/preview",
				"admin", preview, 200), &estimate)
			if estimate.Amount == nil || estimate.SupplierEstimate == nil {
				t.Fatal("missing tier estimate", item.Model.Name, params)
			}
			if item.UpstreamModel == "qwen-image-3.0-pro" && params["resolution"] == "2K" {
				preview.ReferenceImageCount = 3
				decodeBillingResponse(t, request("POST", admin+"credits/prices/"+item.Model.ID+"/preview",
					"admin", preview, 200), &estimate)
				if estimate.Amount == nil || *estimate.Amount != "17920000" ||
					estimate.SupplierEstimate == nil || estimate.SupplierEstimate.Amount != "0.064" {
					t.Fatal("reference images did not add to both meters", estimate)
				}
			}
		}
		priced++
	}
	if priced != 4 {
		t.Fatal("missing models", priced)
	}
	edit.APIKey = fixtureDirectoryKey
	var connection models.Connection
	decodeBillingResponse(t, request("PUT", path, "admin", edit, 200), &connection)
	if !connection.Enabled || !connection.HasKey || connection.Version != 2 {
		t.Fatal("credential did not unlock the channel", connection)
	}
}

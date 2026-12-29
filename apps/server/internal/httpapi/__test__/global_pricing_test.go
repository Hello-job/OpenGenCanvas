package httpapitest

import (
	"testing"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
)

func testGlobalPricing(t *testing.T, db *database.DB, request directoryRequest) {
	t.Helper()
	const path = "/api/v1/admin/credits/pricing-policy"
	read := func() credits.GlobalPolicy {
		var result credits.GlobalPolicy
		decodeBillingResponse(t, request("GET", path, "admin", nil, 200), &result)
		return result
	}
	preview := func(input credits.PolicyUpdate) credits.PolicyPreview {
		var result credits.PolicyPreview
		decodeBillingResponse(t, request("POST", path+"/preview", "admin", input, 200), &result)
		return result
	}
	request("GET", path, "user", nil, 403)
	in := credits.PolicyUpdate{GlobalPolicy: read()}
	if in.Policy.CNYPerCredit != "0.03" || in.Policy.MarkupPercent != "" {
		t.Fatal(in)
	}
	in.Policy.MarkupPercent = "25"
	in.Policy.CNYPerUSD = "0"
	request("POST", path+"/preview", "admin", in, 400)
	in.Policy.CNYPerUSD = "7"
	p := preview(in)
	if len(p.Models) != 0 || read().Version != in.Version {
		t.Fatal("preview changed legacy prices or policy")
	}
	in.Preview = p.Preview
	request("PUT", path, "user", in, 403)
	request("PUT", path, "admin", in, 200)
	request("PUT", path, "admin", in, 409)

	var list struct{ Items []credits.PriceModel }
	decodeBillingResponse(t, request("GET", "/api/v1/admin/credits/prices", "admin", nil, 200), &list)
	enabled := false
	var model models.Published
	decodeBillingResponse(t, request("POST", "/api/v1/admin/models", "admin", models.ModelInput{
		Enabled: &enabled, ConnectionID: list.Items[0].ConnectionID,
		TemplateID: "apimart:seedream-4.0", Name: "Global pricing fixture",
	}, 200), &model)
	decodeBillingResponse(t, request("GET", "/api/v1/admin/credits/prices", "admin", nil, 200), &list)
	var m credits.PriceModel
	for _, item := range list.Items {
		if item.Model.ID == model.ID {
			m = item
			break
		}
	}
	if len(m.Model.Fields) == 0 {
		t.Fatal("missing model fields")
	}
	mustProvider(t, db.ORM.Exec(`INSERT INTO model_supplier_cost_drafts
		(model_id,template_revision,connection_id,connection_version,tiers)
		SELECT ?,?,id,version,
		'[{"action":"generation","when":{},"unit":"request","cost":{"currency":"CNY","rate":"0.24"}}]'
		FROM provider_connections WHERE id=?`, m.Model.ID, m.Model.Revision, m.ConnectionID).Error)
	in = credits.PolicyUpdate{GlobalPolicy: read(), IncludeDrafts: true}
	p = preview(in)
	if len(p.Models) != 1 || p.Models[0].Rules[0].Rate != "10000000" {
		t.Fatal("draft preview", p)
	}
	in.Preview = p.Preview
	request("PUT", path, "admin", in, 200)
	m.Version++
	sale := credits.Rule{GlobalVersion: read().Version, Unit: "request", Rate: "0", Action: "generation",
		Cost:  &gateway.SupplierRates{Currency: "CNY", Rate: "0.21"},
		Items: []credits.ChargeItem{{Name: "附加费", Meter: "request", Currency: "CNY", CostRate: "0.03"}}}
	field := m.Model.Fields[0]
	fixed := credits.Rule{Unit: "request", Rate: "7500", Action: "generation",
		When: map[string]any{field.Key: field.Default}}
	input := credits.PriceInput{Version: m.Version, TemplateRevision: m.Model.Revision,
		Rules: []credits.Rule{sale, fixed}}
	book := "/api/v1/admin/credits/prices/" + m.Model.ID
	var published credits.Price
	decodeBillingResponse(t, request("PUT", book, "admin", input, 200), &published)
	if published.Rules[0].Rate != "8750000" || published.Rules[0].Items[0].SaleRate != "1250000" {
		t.Fatal(published.Rules)
	}
	parameters := map[string]any{}
	for _, f := range m.Model.Fields {
		parameters[f.Key] = f.Default
	}
	sample := credits.PricePreviewInput{
		PriceSample: credits.PriceSample{Parameters: parameters, TemplateRevision: m.Model.Revision},
		Rules:       []credits.Rule{sale}, Action: "generation"}
	request("PUT", "/api/v1/admin/gateway/procurement/"+m.Model.ID, "admin",
		gateway.ProcurementInput{TemplateRevision: m.Model.Revision,
			Tiers: []gateway.ProcurementTier{{Action: "generation", When: map[string]any{},
				Unit: "request", Cost: gateway.SupplierRates{Currency: "CNY", Rate: "0.24"}}}}, 200)
	var trial credits.PricePreview
	decodeBillingResponse(t, request("POST", book+"/preview", "admin", sample, 200), &trial)
	if trial.Amount == nil || *trial.Amount != "10000000" || trial.Margin == nil || trial.Margin.ProfitCNY != "0.06" ||
		trial.Margin.Percent != "20.00" {
		t.Fatal(trial)
	}
	in = credits.PolicyUpdate{GlobalPolicy: read()}
	in.Policy.MarkupPercent = "50"
	p = preview(in)
	if len(p.Models) != 1 || p.Models[0].Rules[0].Rate != "10500000" ||
		p.Models[0].Rules[0].Items[0].SaleRate != "1500000" ||
		p.Models[0].Rules[1].Rate != "7500" {
		t.Fatal(p.Models)
	}
	in.Preview = p.Preview
	input.Version++
	request("PUT", book, "admin", input, 200)
	request("PUT", path, "admin", in, 409)
	if read().Version != in.Version {
		t.Fatal("stale preview wrote settings")
	}
	in.Preview = preview(in).Preview
	request("PUT", path, "admin", in, 200)
	request("POST", book+"/preview", "admin", sample, 409)
}

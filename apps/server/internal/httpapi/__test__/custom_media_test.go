package httpapitest

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func testCustomMedia(t *testing.T, request directoryRequest, ms *storefront.Service) {
	t.Helper()
	ctx := context.Background()
	const route = "/api/v1/admin/models"
	var conn models.Connection
	connection := map[string]any{"name": "规格测试", "provider": "apimart", "baseUrl": "https://relay.example.test/v1",
		"apiKey": "local-fixture", "enabled": true}
	decodeBillingResponse(t, request("POST", "/api/v1/admin/connections", "admin", connection, 200), &conn)
	custom := models.CustomMedia{UpstreamModel: "fixture/novel-v1", Source: "fixture-contract", PromptLimit: 4000,
		Parameters: []models.CustomMediaParameter{
			{Key: "resolution", Target: "output_size", Label: "清晰度", Values: []any{"720p", "1080p"}, Default: "720p"},
			{Key: "duration", Target: "seconds", Label: "时长", Values: []any{5, 10}, Default: 5},
		}, Rules: []models.ParameterRule{{
			When: map[string]any{"resolution": "1080p"}, Allowed: map[string][]any{"duration": {5}}}}}
	enabled := true
	input := models.ModelInput{ConnectionID: conn.ID, TemplateID: "custom:video", Name: "Fixture video",
		Enabled: &enabled, CustomMedia: &custom}
	request("POST", route, "user", input, 403)
	request("POST", "/api/v1/admin/agent/models", "admin", input, 404)
	custom.Parameters[0].Target = "model"
	request("POST", route, "admin", input, 400)
	custom.Parameters[0].Target = "output_size"
	var row models.Published
	decodeBillingResponse(t, request("POST", route, "admin", input, 200), &row)
	request("POST", route, "admin", input, 409)
	if strings.Contains(request("GET", "/api/v1/models", "user", nil, 200).Body.String(), row.ID) {
		t.Fatal("unlisted model visible")
	}
	var adminRows struct{ Models []models.Published }
	decodeBillingResponse(t, request("GET", route, "admin", nil, 200), &adminRows)
	var revision string
	for _, item := range adminRows.Models {
		if item.ID == row.ID && item.CustomMedia != nil && item.BoundTemplate != nil {
			revision = item.BoundTemplate.Revision
		}
	}
	if revision == "" {
		t.Fatal("persisted definition missing")
	}
	publish := func(row models.Published, conn models.Connection, revision string) {
		request(
			"POST",
			listingPath,
			"admin",
			batch(
				credits.ListingChange{
					ModelID:           row.ID,
					ChannelVersion:    row.Version,
					ConnectionVersion: conn.Version,
					TemplateRevision:  revision,
					Strategy:          "manual",
					Rules:             []credits.Rule{{Action: "generation", Unit: "second", Rate: "2000"}},
				},
			),
			200,
		)
	}
	publish(row, conn, revision)
	catalog := request("GET", "/api/v1/models", "user", nil, 200).Body.String()
	if !strings.Contains(catalog, row.ID) || strings.Contains(catalog, "output_size") ||
		strings.Contains(catalog, custom.Source) {
		t.Fatal("public custom model missing or includes private adapter configuration")
	}
	valid := map[string]any{"resolution": "1080p", "duration": float64(5)}
	invalid := map[string]any{"resolution": "1080p", "duration": float64(10)}
	frozen, err := ms.ResolveExecution(ctx, row.ID, revision, valid)
	mustProvider(t, err)
	if frozen.Protocol.Parameters["resolution"] != "output_size" || frozen.Protocol.Path != "/videos/generations" {
		t.Fatal("execution lost supplier mapping")
	}
	transport := imageTransport(func(r *http.Request) (*http.Response, error) {
		var payload map[string]any
		mustProvider(t, json.NewDecoder(r.Body).Decode(&payload))
		if r.URL.Path != "/v1/videos/generations" || payload["output_size"] != "1080p" ||
			payload["seconds"] != float64(5) || payload["model"] != custom.UpstreamModel || len(payload) != 4 {
			t.Fatal("incorrect supplier request", payload)
		}
		const reply = `{"code":200,"data":[{"task_id":"fixture-custom-task"}]}`
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(reply))}, nil
	})
	adapter := apimart.Client{HTTP: &http.Client{Transport: transport}}
	_, err = adapter.SubmitMedia(ctx, frozen.Runtime, frozen.UpstreamModel, "fixture",
		valid, nil, nil, *frozen.Protocol)
	mustProvider(t, err)
	if _, err = ms.ResolveExecution(ctx, row.ID, revision, invalid); err != models.ErrInvalid {
		t.Fatal("invalid duration accepted")
	}
	pricePath := "/api/v1/admin/credits/prices/" + row.ID
	usagePrice := credits.PriceInput{Version: 1, TemplateRevision: revision, Rules: []credits.Rule{{
		When: map[string]any{}, Unit: "token", Rate: "0", Tokens: &credits.TokenRates{Input: "1000", Output: "1000"},
	}}}
	request("PUT", pricePath, "admin", usagePrice, 400)
	price := credits.PriceInput{Version: 1, TemplateRevision: revision,
		Rules: []credits.Rule{{When: invalid, Unit: "second", Rate: "2000",
			CostUnit: "request", Cost: &gateway.SupplierRates{Currency: "USD", Rate: "0.5"}}}}
	request("PUT", pricePath, "admin", price, 400)
	price.Rules[0].When = map[string]any{"resolution": "1080p"}
	request("PUT", pricePath, "admin", price, 200)
	preview := credits.PricePreviewInput{
		PriceSample: credits.PriceSample{TemplateRevision: revision, Parameters: valid},
		Rules:       price.Rules, Action: "generation"}
	var output credits.PricePreview
	decodeBillingResponse(t, request("POST", pricePath+"/preview", "admin", preview, 200), &output)
	if output.Amount == nil || *output.Amount != "10000" || output.SupplierEstimate != nil {
		t.Fatal("unexpected spec price", output)
	}
	request("PUT", "/api/v1/admin/gateway/procurement/"+row.ID, "admin",
		gateway.ProcurementInput{TemplateRevision: revision,
			Tiers: []gateway.ProcurementTier{{Action: "generation", When: map[string]any{},
				Unit: "request", Cost: gateway.SupplierRates{Currency: "USD", Rate: "0.4"}}}}, 200)
	decodeBillingResponse(t, request("POST", pricePath+"/preview", "admin", preview, 200), &output)
	if output.SupplierEstimate == nil || output.SupplierEstimate.Amount != "0.4" || *output.Amount != "10000" {
		t.Fatal("procurement changed retail price or ignored independent channel tariff")
	}
	preview.Parameters = invalid
	request("POST", pricePath+"/preview", "admin", preview, 400)
	var second models.Connection
	connection["name"], connection["baseUrl"] = "同名模型渠道 B", "https://second.example.test/v1"
	decodeBillingResponse(t, request("POST", "/api/v1/admin/connections", "admin", connection, 200), &second)
	input.ConnectionID = second.ID
	custom.Parameters[0].Values = []any{"720p"}
	custom.Rules = nil
	var other models.Published
	decodeBillingResponse(t, request("POST", route, "admin", input, 200), &other)
	if other.ID == row.ID || other.BoundTemplate.Revision == revision {
		t.Fatal("connection bindings not independent")
	}
	publish(other, second, other.BoundTemplate.Revision)
	if _, err = ms.ResolveExecution(ctx, other.ID, other.BoundTemplate.Revision, valid); err != models.ErrInvalid {
		t.Fatal("other channel accepted 1080p")
	}
	input.ConnectionID = row.ConnectionID
	custom.Parameters[0].Values = []any{"720p", "1080p"}
	custom.Parameters[0].Target = "size"
	input.Version, input.TemplateID = row.Version, row.TemplateID
	request("PUT", route+"/"+row.ID, "admin", input, 200)
	request("PUT", route+"/"+row.ID, "admin", input, 409)
	if _, err = ms.ResolveExecution(ctx, row.ID, revision, valid); err != models.ErrConflict {
		t.Fatal("stale revision accepted")
	}
	if frozen.Protocol.Parameters["resolution"] != "output_size" {
		t.Fatal("frozen mapping changed")
	}
}

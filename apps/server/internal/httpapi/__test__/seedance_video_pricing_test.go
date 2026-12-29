package httpapitest

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/riverqueue/river"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
)

const seedanceTestKey = "seedance-video-pricing-fixture"

func seedanceBillingResponse(t *testing.T, req *http.Request) (*http.Response, error) {
	t.Helper()
	if req.Header.Get("Authorization") != "Bearer "+seedanceTestKey {
		t.Error("unexpected Seedance credential")
	}
	response := func(status int, body string) (*http.Response, error) {
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}, nil
	}
	switch req.URL.Path {
	case "/v1/uploads/videos":
		if req.Method != "POST" || req.URL.Query().Get("retention_days") != "3" {
			t.Error("incorrect relay video upload")
		}
		file, header, err := req.FormFile("file")
		if err != nil {
			t.Error(err)
			return response(400, "{}")
		}
		defer file.Close()
		if header.Header.Get("Content-Type") != "video/mp4" || header.Size == 0 {
			t.Error("invalid uploaded video")
		}
		return response(200, `{"url":"https://cdn.example.com/staged.mp4"}`)
	case "/v1/videos/generations":
		var payload struct {
			Model    string   `json:"model"`
			Prompt   string   `json:"prompt"`
			Mode     string   `json:"omni_reference_task_type"`
			Videos   []string `json:"video_urls"`
			Size     string   `json:"size"`
			Duration int      `json:"duration"`
		}
		if json.NewDecoder(req.Body).Decode(&payload) != nil || req.Method != "POST" ||
			payload.Model != "seedance-2.5" || len(payload.Videos) != 1 {
			t.Error("expected the validated reference-video generation request")
		}
		if strings.HasPrefix(payload.Prompt, "local mode ") {
			want := strings.TrimPrefix(payload.Prompt, "local mode ")
			seconds := map[string]int{"edit": -1, "extend": 6}[want]
			if payload.Size != "adaptive" || payload.Mode != want || payload.Duration != seconds ||
				len(payload.Videos) != 1 || payload.Videos[0] != "https://cdn.example.com/staged.mp4" {
				t.Errorf("incorrect native %s delivery: %+v", want, payload)
			}
			return response(200, `{"code":200,"data":[{"task_id":"seedance_`+want+`_fixture"}]}`)
		}
		if payload.Mode != "reference" {
			t.Error("expected reference task")
		}
		if payload.Prompt == "formula only" {
			return response(200, `{"code":200,"data":[{"task_id":"seedance_formula_fixture"}]}`)
		}
		return response(200, `{"code":200,"data":[{"task_id":"seedance_billing_fixture"}]}`)
	case "/v1/tasks/seedance_edit_fixture", "/v1/tasks/seedance_extend_fixture", "/v1/tasks/seedance_billing_fixture":
		id := strings.TrimPrefix(req.URL.Path, "/v1/tasks/")
		return response(200, `{"code":200,"data":{"id":"`+id+`","status":"completed",`+
			`"cost":1.026,"usage":{"completion_tokens":171000},"result":{"videos":`+
			`[{"url":["https://cdn.example.com/result.mp4"]}]}}}`)
	case "/v1/logs/requests/seedance_edit_fixture", "/v1/logs/requests/seedance_extend_fixture",
		"/v1/logs/requests/seedance_billing_fixture":
		return response(404, `{"error":{"message":"no log yet"}}`)
	case "/v1/tasks/seedance_formula_fixture":
		return response(200, `{"code":200,"data":{"id":"seedance_formula_fixture","status":"completed",`+
			`"result":{"videos":[{"url":["https://cdn.example.com/result.mp4"]}]}}}`)
	case "/v1/logs/requests/seedance_formula_fixture":
		return response(404, `{"error":{"message":"no log yet"}}`)
	default:
		t.Error("unexpected Seedance provider request path")
		return response(404, "{}")
	}
}

type videoPricingRequest func(method, path string, body any, role string, want int) []byte

func createSeedancePrice(t *testing.T, request videoPricingRequest) models.PublicModel {
	t.Helper()
	var conn models.Connection
	mustProvider(t, json.Unmarshal(request("POST", "/api/v1/admin/connections", models.ConnectionInput{
		Name: "Seedance pricing fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1",
		APIKey: seedanceTestKey, Enabled: imagePtr(true),
	}, "admin", 200), &conn))
	var published models.Published
	mustProvider(t, json.Unmarshal(request("POST", "/api/v1/admin/models", models.ModelInput{
		TemplateID: "apimart:seedance-2.5", ConnectionID: conn.ID, Name: "Seedance 2.5", Enabled: imagePtr(true),
	}, "admin", 200), &published))
	model := videoPriceItem(t, request, published.ID).Model
	plan := credits.ConnectionPricePlan{
		ConnectionVersion: conn.Version,
		Policy:            credits.CostPolicy{MarkupPercent: "25", CNYPerCredit: "0.05", CNYPerUSD: "7"},
		Models: []credits.ConnectionCostPlan{{
			Model: model.ID, TemplateRevision: model.Revision, Tiers: []credits.CostTier{
				seedanceCostTier("generation", "output_seconds", "0.216", "10"),
				seedanceCostTier("video_reference", "output_and_reference_seconds", "0.1296", "6"),
			},
		}},
	}
	path := "/api/v1/admin/credits/connection-prices/" + conn.ID
	request("PUT", path, plan, "user", 403)
	request("PUT", path, plan, "admin", 200)
	request("PUT", path, plan, "admin", 409)
	return listVideoPrice(t, request, model.ID)
}

func videoPriceItem(t *testing.T, request videoPricingRequest, id string) credits.PriceModel {
	t.Helper()
	var prices struct{ Items []credits.PriceModel }
	mustProvider(t, json.Unmarshal(request("GET", "/api/v1/admin/credits/prices", nil, "admin", 200), &prices))
	for _, item := range prices.Items {
		if item.Model.ID == id {
			return item
		}
	}
	t.Fatalf("missing video endpoint %s", id)
	return credits.PriceModel{}
}

func listVideoPrice(t *testing.T, request videoPricingRequest, id string) models.PublicModel {
	t.Helper()
	change := scenarioListing(videoPriceItem(t, request, id))
	request("POST", listingPath, batch(change), "admin", 200)
	var catalog struct{ Models []models.PublicModel }
	mustProvider(t, json.Unmarshal(request("GET", "/api/v1/models", nil, "user", 200), &catalog))
	for _, model := range catalog.Models {
		if model.ID == id {
			return model
		}
	}
	t.Fatalf("missing listed video model %s", id)
	return models.PublicModel{}
}

func seedanceCostTier(action, formula, seconds, tokens string) credits.CostTier {
	return credits.CostTier{
		Action: action, Unit: "token", When: map[string]any{}, Reserve: "2000000000",
		Settlement: credits.APIMartBilledTokens,
		Cost:       gateway.SupplierRates{Currency: "USD", Input: "0", Output: tokens},
		Estimate: &credits.VideoEstimateRule{
			Formula: formula, Cost: &gateway.SupplierRates{Currency: "USD", Rate: seconds},
		},
	}
}

func testSeedanceVideoPricing(
	t *testing.T, media *generation.Service, store *storage.Store, request videoPricingRequest,
) {
	t.Helper()
	model := createSeedancePrice(t, request)
	ctx := context.Background()
	const user = "video-tool-test-user"
	const scopeID = "personal:" + user
	const assetID = "4b11a2e9-843d-4ed5-ab49-25acc1cc25da"
	clip, err := os.ReadFile("../../storage/testdata/reference-five-seconds.mp4")
	mustProvider(t, err)
	stored, err := store.PutObject(ctx, nil, assetID, clip, true)
	mustProvider(t, err)
	if stored.DurationMS != 5000 {
		t.Fatalf("incorrect MP4 metadata: %d", stored.DurationMS)
	}
	// An asset archived before the new duration field is filled from its stored video.
	ref := generation.Asset{
		ID: assetID, ScopeID: scopeID, UserID: user, StorageBackend: stored.Backend, StorageKey: stored.Key,
		ContentType: stored.MIME, ByteSize: stored.Size, Width: stored.Width, Height: stored.Height,
	}
	mustProvider(t, media.DB.ORM.Table("video_assets").Create(&ref).Error)
	params := map[string]any{"ratio": "16:9", "resolution": "720p", "duration": 5, "audio": true}
	input := credits.EstimateInput{ReferenceCount: imagePtr(0), Input: credits.QuoteInput{
		ScopeID: scopeID, ModelID: model.ID, TemplateRevision: model.Revision, Parameters: params,
		Prompt: "A paper boat on calm water",
	}}
	const path = "/api/v1/credit-estimates"
	assertEstimate := func(body []byte, want string) {
		t.Helper()
		var estimate credits.Estimate
		mustProvider(t, json.Unmarshal(body, &estimate))
		if !estimate.Estimated || estimate.Amount != want {
			t.Fatalf("got estimate %+v, want %s", estimate, want)
		}
	}
	assertEstimate(request("POST", path, input, "user", 200), "189000000")
	params["duration"] = 8
	assertEstimate(request("POST", path, input, "user", 200), "302400000")
	params["duration"] = 5
	input.InputVideoAssetIDs = []string{assetID}
	assertEstimate(request("POST", path, input, "user", 200), "226800000")
	input.Input.ScopeID = "personal:video-tool-test-other"
	request("POST", path, input, "other", 404)
	var measured generation.Asset
	mustProvider(t, media.DB.ORM.Table("video_assets").First(&measured, "id = ?", assetID).Error)
	if measured.DurationMS != 5000 {
		t.Fatal("verified legacy duration was not persisted")
	}
	assertSeedanceSettlement(t, media, request, model, scopeID, assetID, params)
	t.Run("relay-input", func(t *testing.T) { testRelayVideoModes(t, media, request, model, scopeID, assetID) })
	input.Input.ScopeID = scopeID
	testVideoChargeItems(t, request, input)
	testSeedancePixelFrameQuote(t, media, request, input)
}

func testSeedancePixelFrameQuote(t *testing.T, media *generation.Service, request videoPricingRequest,
	input credits.EstimateInput) {
	t.Helper()
	in := input.Input
	in.Prompt = "formula only"
	input.Input = in
	rule := credits.Rule{Action: "video_reference", Unit: "token", Rate: "0", Reserve: "300000",
		Tokens: &credits.TokenRates{Input: "0", Output: "1000000"}, Settlement: credits.SeedancePixelFrames,
		Estimate: &credits.VideoEstimateRule{Formula: credits.SeedancePixelFrames, Rate: "0"}}
	pricePath := "/api/v1/admin/credits/prices/" + in.ModelID
	request("PUT", pricePath, credits.PriceInput{Version: 2, TemplateRevision: in.TemplateRevision,
		Rules: []credits.Rule{rule}}, "admin", 200)
	var estimate credits.Estimate
	mustProvider(t, json.Unmarshal(request("POST", "/api/v1/credit-estimates", input, "user", 200), &estimate))
	if estimate.Amount != "216000" || estimate.VideoTokens == nil || estimate.VideoTokens.ReservedTokens != 237600 {
		t.Fatalf("pixel frame quote: %+v", estimate)
	}
	const path = "/api/v1/tools/video-generator/tasks"
	var task generation.Task
	body := generation.VideoToolInput{ScopeID: in.ScopeID, RequestID: "eb7f3437-8d8e-45e6-a876-f28d70c977d1",
		ModelID: in.ModelID, TemplateRevision: in.TemplateRevision, Prompt: in.Prompt, Parameters: in.Parameters,
		InputVideoAssetIDs: input.InputVideoAssetIDs}
	mustProvider(t, json.Unmarshal(request("POST", path, body, "user", 201), &task))
	worker := &generation.Worker{Service: media}
	for range 4 {
		_ = worker.Work(context.Background(), &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	result := request("GET", path+"/"+task.ID+"?scopeId="+in.ScopeID, nil, "user", 200)
	mustProvider(t, json.Unmarshal(result, &task))
	if task.Status != "succeeded" || task.Billing == nil || task.Billing.State != "settled" ||
		task.Billing.Consumed == nil || *task.Billing.Consumed != "216000" {
		t.Fatal("formula settlement differs from quote", string(result))
	}
}

func assertSeedanceSettlement(
	t *testing.T, media *generation.Service, request videoPricingRequest, model models.PublicModel,
	scopeID, assetID string, params map[string]any,
) {
	t.Helper()
	media.InputBaseURL = "https://input.example.com"
	const path = "/api/v1/tools/video-generator/tasks"
	const requestID = "eb7f3437-8d8e-45e6-a876-f28d70c977d0"
	var task generation.Task
	mustProvider(t, json.Unmarshal(request("POST", path, generation.VideoToolInput{
		ScopeID: scopeID, RequestID: requestID, ModelID: model.ID, TemplateRevision: model.Revision,
		Prompt: "A paper boat on calm water", Parameters: params, InputVideoAssetIDs: []string{assetID},
	}, "user", 201), &task))
	worker := &generation.Worker{Service: media}
	for range 4 {
		_ = worker.Work(context.Background(), &river.Job[generation.Args]{Args: generation.Args{TaskID: task.ID}})
	}
	result := request("GET", path+"/"+task.ID+"?scopeId="+scopeID, nil, "user", 200)
	mustProvider(t, json.Unmarshal(result, &task))
	if task.Status != "succeeded" || task.Billing == nil || task.Billing.State != "settled" ||
		task.Billing.Consumed == nil || *task.Billing.Consumed != "179550000" || task.Billing.QuoteID != nil {
		t.Fatal("settlement did not use the billed Token count", string(result))
	}
}

func testVideoChargeItems(t *testing.T, request videoPricingRequest, input credits.EstimateInput) {
	t.Helper()
	pricePath := "/api/v1/admin/credits/prices/" + input.Input.ModelID
	rule := credits.Rule{Action: "video_reference", Unit: "request", Rate: "0", When: map[string]any{"audio": true},
		Items: []credits.ChargeItem{
			{Name: "生成", Meter: "second", SaleRate: "1200"},
			{Name: "参考", Meter: "reference_seconds", SaleRate: "250"},
			{Name: "声音", Meter: "second", SaleRate: "100"},
		}}
	costPath := "/api/v1/admin/gateway/procurement/" + input.Input.ModelID
	cost := gateway.ProcurementInput{TemplateRevision: input.Input.TemplateRevision, Tiers: []gateway.ProcurementTier{{
		Action: rule.Action, Unit: "request", When: rule.When, Cost: gateway.SupplierRates{Currency: "CNY", Rate: "0"},
		Items: []gateway.PurchaseItem{
			{Name: "生成", Meter: "second", CostRate: "0.8", Currency: "CNY"},
			{Name: "参考", Meter: "reference_seconds", CostRate: "0.2", Currency: "CNY"},
		},
	}}}
	request("PUT", costPath, cost, "admin", 200)
	draft := credits.PriceInput{Version: 1, TemplateRevision: input.Input.TemplateRevision, Rules: []credits.Rule{rule}}
	request("PUT", pricePath, draft, "admin", 200)
	var estimate credits.Estimate
	mustProvider(t, json.Unmarshal(request("POST", "/api/v1/credit-estimates", input, "user", 200), &estimate))
	if estimate.Amount != "7750" {
		t.Fatal(estimate)
	}
	sample := credits.PriceSample{TemplateRevision: input.Input.TemplateRevision, Parameters: input.Input.Parameters}
	preview := credits.PricePreviewInput{PriceSample: sample, ReferenceDurationMS: 5000, Rules: draft.Rules,
		Action: rule.Action, Prompt: "boat"}
	var result credits.PricePreview
	mustProvider(t, json.Unmarshal(request("POST", pricePath+"/preview", preview, "admin", 200), &result))
	if result.Amount == nil || *result.Amount != estimate.Amount || result.SupplierEstimate == nil ||
		result.SupplierEstimate.Currency != "CNY" || result.SupplierEstimate.Amount != "5" {
		t.Fatal(result)
	}
	input.Input.InputVideoAssetIDs = input.InputVideoAssetIDs
	var quote credits.Quote
	mustProvider(t, json.Unmarshal(request("POST", "/api/v1/credit-quotes", input.Input, "user", 200), &quote))
	if quote.Amount != 7750 {
		t.Fatal(quote)
	}
	cost.Version++
	cost.Tiers[0].Items[1].Currency = "USD"
	request("PUT", costPath, cost, "admin", 400)
}

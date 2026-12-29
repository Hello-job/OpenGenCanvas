package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	gatewayapi "opengencanvas.local/server/internal/httpapi/gateway"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	toolsapi "opengencanvas.local/server/internal/httpapi/tools"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

const fixtureDirectoryKey = "directory-fixture-secret"
const providerDirectoryPath = "/api/v1/admin/gateway/provider-catalog/media"

func TestProviderPricingIntegration(t *testing.T)   { runPricingFixture(t, false) }
func TestGatewayStorefrontIntegration(t *testing.T) { runPricingFixture(t, true) }
func runPricingFixture(t *testing.T, storefrontOnly bool) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	mustProvider(t, err)
	defer db.Close()
	mustProvider(t, database.Migrate(ctx, db))
	accounts := auth.New(db.ORM, "http://127.0.0.1:3043", nil)
	accounts.AdminPublicURL = "http://127.0.0.1:3044"
	const pass = "Directory browser fixture 23!"
	hash, err := auth.HashPassword(pass)
	mustProvider(t, err)
	tokens := map[string]string{}
	for _, role := range []string{"admin", "user"} {
		u := auth.User{ID: "dir-" + role, Email: "directory-" + role + "@example.test", PasswordHash: hash, Role: role}
		mustProvider(t, db.ORM.Create(&u).Error)
		mustProvider(t, scope.EnsurePersonal(db.ORM, u.ID))
		_, token, err := accounts.Login(ctx, u.Email, pass)
		mustProvider(t, err)
		tokens[role] = token
	}
	presetFile := filepath.Join(t.TempDir(), "channels.json")
	mustProvider(t, os.WriteFile(presetFile, []byte(`[{"id":"fixture-media","kind":"gateway","name":"Fixture",
 "provider":"apimart","baseUrl":"https://api.apimart.ai/v1"}]`), 0600))
	t.Setenv("MODEL_CHANNEL_PRESETS_FILE", presetFile)
	ms, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{13}, 32)))
	mustProvider(t, err)
	var reads atomic.Int64
	client := directoryTransport(t, &reads)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpapi.New(func(c context.Context) error { return database.Ready(c, db) }, logger, accounts)
	gatewayapi.Register(router, accounts, ms.Directory, client)
	creditsapi.Register(router, accounts, ms, client, nil)
	registerModelRoutes(router, accounts, ms)
	platformapi.Register(router, accounts, &platform.Service{DB: db.ORM}, nil)
	request := func(method, path, role string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		data, err := json.Marshal(body)
		mustProvider(t, err)
		req := httptest.NewRequest(method, path, bytes.NewReader(data))
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[role]})
		req.Header.Set("Origin", accounts.AdminPublicURL)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d %s", method, path, w.Code, want, w.Body.String())
		}
		if strings.Contains(w.Body.String(), fixtureDirectoryKey) {
			t.Fatal("connection credentials appeared in the response")
		}
		return w
	}
	request("PUT", "/api/v1/admin/credits/sales", "admin", fixtureSalesRates(1, "20000000", "140000000"), 200)
	if !storefrontOnly {
		testCatalogAndBatch(t, db, request, &reads)
		t.Run("global prices", func(t *testing.T) { testGlobalPricing(t, db, request) })
		t.Run("custom media", func(t *testing.T) { testCustomMedia(t, request, ms) })
		t.Run("copy pricing", func(t *testing.T) { testCopyPricing(t, db, request) })
		t.Run("channel presentation and order migration", func(t *testing.T) { testArchivePresentation(t, request) })
		t.Run("APIMart media draft", func(t *testing.T) { testAPIMartMediaDraft(t, db, request) })
	} else {
		testChannelOffers(t, db, request, ms)
	}
	if marker := os.Getenv("PROVIDER_PRICING_UI_DONE"); marker != "" {
		media := generation.New(db, ms, client, nil)
		agents, err := agent.New(db, ms, "", "", "")
		mustProvider(t, err)
		agents.Media = media
		agentapi.Register(router, accounts, agents)

		toolsapi.Register(router, accounts, media)
		serveProviderPricingFixture(t, router, marker)
		assertEstimateReadOnly(t, db)
	}
}

func mustProvider(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func directoryTransport(t *testing.T, reads *atomic.Int64) *apimart.Client {
	t.Helper()
	transport := imageTransport(func(req *http.Request) (*http.Response, error) {
		reads.Add(1)
		if req.Method != http.MethodGet || req.URL.Host != "api.apimart.ai" ||
			req.Header.Get("Authorization") != "Bearer "+fixtureDirectoryKey {
			return nil, fmt.Errorf("unexpected supplier directory request")
		}
		var data string
		switch req.URL.Path {
		case "/v1/models":
			data = `{"object":"list","data":[{"id":"seedream-5-0-pro"},{"id":"seedream-4.5"}]}`
		case "/v1/pricing/model":
			data = `{"currency":"USD","unit":"per_image","total_usd":0.036,` +
				`"spec_source":"request","price_source":"membership","estimated":false}`
		default:
			return nil, fmt.Errorf("unexpected path")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	return &apimart.Client{HTTP: &http.Client{Transport: transport}}
}

type directoryRequest func(string, string, string, any, int) *httptest.ResponseRecorder

func testCatalogAndBatch(t *testing.T, db *database.DB, request directoryRequest, reads *atomic.Int64) {
	t.Helper()
	const path = providerDirectoryPath + "/fixture-media"
	const first = "apimart:seedream-5-0-pro"
	const second = "apimart:seedream-4.5"
	request("GET", providerDirectoryPath, "user", nil, 403)
	directory := request("GET", providerDirectoryPath, "admin", nil, 200).Body.String()
	if !strings.Contains(directory, first) || !strings.Contains(directory, `"id":"fixture-media"`) {
		t.Fatal("missing catalog preset")
	}
	var verified gateway.CatalogVerification
	key := gateway.CatalogKeyInput{APIKey: fixtureDirectoryKey}
	request("POST", path+"/verify", "user", key, 403)
	decodeBillingResponse(t, request("POST", path+"/verify", "admin", key, 200), &verified)
	if len(verified.Available) != 2 || verified.Verification == "" {
		t.Fatal("verification did not intersect upstream and local catalog")
	}
	var quote apimart.AccountQuote
	sample := gateway.CatalogQuoteInput{
		APIKey: fixtureDirectoryKey, Model: first, Parameters: map[string]any{"resolution": "1K"},
	}
	decodeBillingResponse(t, request("POST", path+"/quote", "admin", sample, 200), &quote)
	if quote.TotalUSD != "0.036" {
		t.Fatal("missing account quote")
	}

	assertDirectoryCounts(t, db, 0, 0)
	in := gateway.CatalogInstallInput{
		Name:         "APIMart installed",
		APIKey:       fixtureDirectoryKey,
		Verification: verified.Verification,
		Models:       []string{first, second},
	}
	wrong := in
	wrong.APIKey = "different-key"
	request("POST", path+"/install", "admin", wrong, 422)
	testCatalogInstallRollback(t, db, request, path, in)
	var conn models.Connection
	decodeBillingResponse(t, request("POST", path+"/install", "admin", in, 200), &conn)
	if !conn.Enabled || !conn.LastTestOK || conn.LastTestVersion != conn.Version {
		t.Fatal("verified connection was not enabled with a test record")
	}
	assertDirectoryCounts(t, db, 1, 2)

	in.Name, in.Verification = "APIMart skipped", ""
	in.Models = in.Models[:1]
	var disabled models.Connection
	decodeBillingResponse(t, request("POST", path+"/install", "admin", in, 200), &disabled)
	if disabled.Enabled || disabled.LastTestOK {
		t.Fatal("skipped verification published an active connection")
	}
	assertDirectoryCounts(t, db, 2, 3)
	testDirectoryReprice(t, request, conn, disabled)
	testImageEstimates(t, db, request, conn)
	testIndependentPrice(t, request, path, first, verified.Verification)
	if reads.Load() != 2 {
		t.Fatalf("preview or save contacted a provider: %d reads", reads.Load())
	}
}

func testIndependentPrice(t *testing.T, request directoryRequest, path, key, verification string) {
	t.Helper()
	tier := credits.CostTier{Action: "generation", Unit: "token", When: map[string]any{},
		Cost:        gateway.SupplierRates{Currency: "USD", Input: "2", Output: "4"},
		Independent: &credits.IndependentPrice{Unit: "request", Rate: "7000"}}
	in := gateway.CatalogInstallInput{
		Name:         "Independent price",
		APIKey:       fixtureDirectoryKey,
		Verification: verification,
		Models:       []string{key},
	}
	var c models.Connection
	decodeBillingResponse(t, request("POST", path+"/install", "admin", in, 200), &c)
	var list struct{ Items []credits.PriceModel }
	decodeBillingResponse(t, request("GET", "/api/v1/admin/credits/prices", "admin", nil, 200), &list)
	for _, m := range list.Items {
		if m.ConnectionID != c.ID {
			continue
		}
		request("PUT", "/api/v1/admin/gateway/procurement/"+m.Model.ID, "admin",
			gateway.ProcurementInput{TemplateRevision: m.Model.Revision,
				Tiers: []gateway.ProcurementTier{{Action: "generation",
					When: map[string]any{}, Unit: "token", Cost: tier.Cost}}}, 200)
		initial := credits.ConnectionPricePlan{
			ConnectionVersion: c.Version,
			Models: []credits.ConnectionCostPlan{
				{Model: m.Model.ID, TemplateRevision: m.Model.Revision, Tiers: []credits.CostTier{tier}},
			},
		}
		var initialResult []credits.PlannedPrice
		decodeBillingResponse(
			t,
			request("PUT", "/api/v1/admin/credits/connection-prices/"+c.ID, "admin", initial, 200),
			&initialResult,
		)
		rule := initialResult[0].Rules[0]
		if rule.CostUnit != "token" || rule.Unit != "request" || rule.Rate != "7000" {
			t.Fatal(rule)
		}
		sample := credits.PricePreviewInput{Rules: initialResult[0].Rules, Action: "generation"}
		sample.TemplateRevision, sample.Parameters = m.Model.Revision, map[string]any{}
		for _, field := range m.Model.Fields {
			sample.Parameters[field.Key] = field.Default
		}
		inCount, outCount := int64(1000), int64(500)
		sample.Usage = &credits.TokenUsage{Input: &inCount, Output: &outCount}
		var result credits.PricePreview
		previewPath := "/api/v1/admin/credits/prices/" + m.Model.ID + "/preview"
		decodeBillingResponse(t, request("POST", previewPath, "admin", sample, 200), &result)
		if result.SupplierEstimate == nil || result.SupplierEstimate.Amount != "0.004" ||
			result.Amount == nil || *result.Amount != "7000" {
			t.Fatal(result)
		}
		batch := credits.ConnectionPricePlan{ConnectionVersion: c.Version,
			Policy: credits.CostPolicy{CNYPerCredit: "1", MarkupPercent: "400"},
			Models: []credits.ConnectionCostPlan{
				{Model: m.Model.ID, TemplateRevision: m.Model.Revision, Version: 1},
			}}
		var prices []credits.PlannedPrice
		batchPath := "/api/v1/admin/credits/connection-prices/" + c.ID
		decodeBillingResponse(t, request("PUT", batchPath, "admin", batch, 200), &prices)
		if prices[0].Rules[0].Rate != "7000" || prices[0].Rules[0].Cost.Output != "4" {
			t.Fatal(prices)
		}
		return
	}
	t.Fatal("installed model missing")
}

func testImageEstimates(t *testing.T, db *database.DB, request directoryRequest, conn models.Connection) {
	t.Helper()
	const path = "/api/v1/credit-estimates"
	const revision = "apimart-2026-10-26-v2"
	enabled := models.ModelInput{ConnectionID: conn.ID, TemplateID: "apimart:mai-image-2.6", Name: "Mai Image 2.6"}
	wantEnabled := true
	enabled.Enabled = &wantEnabled
	var model models.Published
	decodeBillingResponse(t, request("POST", "/api/v1/admin/models", "admin", enabled, 200), &model)
	const scopeID = "personal:dir-user"
	refs := 0
	in := credits.EstimateInput{ReferenceCount: &refs, Input: credits.QuoteInput{
		ModelID: model.ID, TemplateRevision: revision, ScopeID: scopeID, Prompt: "Red bicycle",
		Parameters: map[string]any{"resolution": "1K", "ratio": "16:9"},
	}}
	request("POST", path, "user", in, 404)
	previewPath := "/api/v1/admin/credits/prices/" + model.ID + "/preview"
	preview := configureImageEstimate(t, request, conn, in.Input, previewPath)
	request(
		"POST",
		listingPath,
		"admin",
		batch(
			credits.ListingChange{
				ModelID:           model.ID,
				ChannelVersion:    model.Version,
				ConnectionVersion: conn.Version,
				TemplateRevision:  revision,
				PriceVersion:      1,
				Strategy:          "existing",
			},
		),
		200,
	)

	for _, tc := range []struct {
		resolution, ratio, amount string
		output                    credits.ImageOutput
	}{
		{"1K", "16:9", "5362560", credits.ImageOutput{Width: 1344, Height: 768, Tokens: 1008}},
		{"2K", "16:9", "12257280", credits.ImageOutput{Width: 2048, Height: 1152, Tokens: 2304}},
		{"1K", "4:1", "12257280", credits.ImageOutput{Width: 3072, Height: 768, Tokens: 2304}},
		{"2K", "4:1", "12257280", credits.ImageOutput{Width: 3072, Height: 768, Tokens: 2304}},
	} {
		in.Input.Parameters["resolution"], in.Input.Parameters["ratio"] = tc.resolution, tc.ratio
		var estimate credits.Estimate
		decodeBillingResponse(t, request("POST", path, "user", in, 200), &estimate)
		if estimate.Amount != tc.amount || estimate.ImageOutput == nil || *estimate.ImageOutput != tc.output {
			t.Fatalf("estimate for %s %s: %+v", tc.resolution, tc.ratio, estimate)
		}
		var adminPreview credits.PricePreview
		decodeBillingResponse(t, request("POST", previewPath, "admin", preview, 200), &adminPreview)
		if adminPreview.Amount == nil || *adminPreview.Amount != tc.amount ||
			adminPreview.ImageOutput == nil || *adminPreview.ImageOutput != tc.output {
			t.Fatalf("draft estimate for %s %s: %+v", tc.resolution, tc.ratio, adminPreview)
		}
	}
	request("POST", path, "", in, 401)
	request("POST", path, "admin", in, 404)
	assertBillingError(t, request("POST", "/api/v1/credit-quotes", "user", in.Input, 422), "pricing_metered")
	refs = 1
	assertBillingError(t, request("POST", path, "user", in, 422), "pricing_metered")
	refs, in.Input.Parameters["ratio"] = 0, "auto"
	assertBillingError(t, request("POST", path, "user", in, 422), "pricing_metered")
	in.Input.Parameters["resolution"] = "4K"
	request("POST", path, "user", in, 400)
	assertEstimateReadOnly(t, db)
}

func configureImageEstimate(
	t *testing.T, request directoryRequest, conn models.Connection, sample credits.QuoteInput, previewPath string,
) credits.PricePreviewInput {
	t.Helper()
	plan := credits.ConnectionPricePlan{
		ConnectionVersion: conn.Version,
		Policy: credits.CostPolicy{
			MarkupPercent: "25", CNYPerCredit: "0.05", CNYPerUSD: "7", PriceCurrency: "USD",
		},
		Models: []credits.ConnectionCostPlan{{
			Model: sample.ModelID, TemplateRevision: sample.TemplateRevision,
			Tiers: []credits.CostTier{{Action: "generation", Unit: "token", When: map[string]any{},
				Reserve: "100000000", Cost: gateway.SupplierRates{Currency: "USD", Input: "4", Output: "30.4"}}},
		}},
	}
	var plans []credits.PlannedPrice
	path := "/api/v1/admin/credits/connection-prices/" + conn.ID
	decodeBillingResponse(t, request("PUT", path, "admin", plan, 200), &plans)
	preview := credits.PricePreviewInput{
		PriceSample: credits.PriceSample{TemplateRevision: sample.TemplateRevision, Parameters: sample.Parameters},
		Rules:       plans[0].Rules, Action: "generation",
	}
	request("POST", previewPath, "user", preview, 403)
	return preview
}

func assertEstimateReadOnly(t *testing.T, db *database.DB) {
	t.Helper()
	for _, table := range []string{"credit_quotes", "credit_entries", "credit_reservations", "image_tasks"} {
		var count int64
		mustProvider(t, db.ORM.Table(table).Count(&count).Error)
		if count != 0 {
			t.Fatalf("estimates wrote to %s", table)
		}
	}
}

func directoryTier(rate string) credits.CostTier {
	return credits.CostTier{
		Action: "generation", Unit: "request", When: map[string]any{},
		Cost: gateway.SupplierRates{Currency: "USD", Rate: rate},
	}
}

func testCatalogInstallRollback(
	t *testing.T, db *database.DB, request directoryRequest, path string, in gateway.CatalogInstallInput,
) {
	t.Helper()
	mustProvider(t, db.ORM.Exec(`
CREATE FUNCTION reject_directory_model() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.template_id = 'apimart:seedream-4.5' THEN RAISE EXCEPTION 'fixture installation failure'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER reject_directory_model BEFORE INSERT ON published_models
FOR EACH ROW EXECUTE FUNCTION reject_directory_model();`).Error)
	request("POST", path+"/install", "admin", in, 500)
	mustProvider(t, db.ORM.Exec("DROP TRIGGER reject_directory_model ON published_models").Error)
	mustProvider(t, db.ORM.Exec("DROP FUNCTION reject_directory_model()").Error)
	assertDirectoryCounts(t, db, 0, 0)
}

func assertDirectoryCounts(t *testing.T, db *database.DB, connections, models int64) {
	t.Helper()
	for table, expected := range map[string]int64{
		"provider_connections": connections, "published_models": models,
		"gateway_models": models, "model_price_books": 0, "model_price_revisions": 0, "retail_listings": 0,
	} {
		var n int64
		mustProvider(t, db.ORM.Table(table).Count(&n).Error)
		if n != expected {
			t.Fatalf("%s contains %d rows, expected %d", table, n, expected)
		}
	}
}

func testDirectoryReprice(t *testing.T, request directoryRequest, conn, other models.Connection) {
	t.Helper()
	var response struct{ Items []credits.PriceModel }
	prices := "/api/v1/admin/credits/prices"
	decodeBillingResponse(t, request("GET", prices, "admin", nil, 200), &response)
	path := "/api/v1/admin/credits/connection-prices/" + conn.ID
	input := credits.ConnectionPricePlan{
		ConnectionVersion: conn.Version,
		Policy: credits.CostPolicy{
			MarkupPercent: "50", CNYPerCredit: "0.05", CNYPerUSD: "7", PriceCurrency: "CNY",
		},
	}
	for _, item := range response.Items {
		if item.ConnectionID == conn.ID {
			input.Models = append(input.Models, credits.ConnectionCostPlan{
				Model: item.Model.ID, Version: item.Version, TemplateRevision: item.Model.Revision,
			})
		}
		if item.ConnectionID == other.ID && item.Enabled {
			t.Fatal("skipped connection has enabled models")
		}
	}
	if len(input.Models) != 2 {
		t.Fatal("missing channel models")
	}
	override := "10"
	input.Models[0].Tiers = []credits.CostTier{directoryTier("0.036")}
	input.Models[1].Tiers = []credits.CostTier{directoryTier("0.024")}
	input.Models[1].MarkupPercent = &override
	policy := input.Policy
	input.Policy = credits.CostPolicy{MarkupPercent: "25", CNYPerCredit: "0.05", CNYPerUSD: "7"}
	var preview []credits.PlannedPrice
	decodeBillingResponse(t, request("POST", path+"/preview", "admin", input, 200), &preview)
	if len(preview) != 2 || preview[0].Rules[0].Rate != "6300000" || preview[1].Rules[0].Rate != "3696000" {
		t.Fatalf("unexpected preview: %+v", preview)
	}
	request("PUT", path, "admin", input, 200)
	input.Policy = policy
	for i := range input.Models {
		input.Models[i].Tiers = nil
		input.Models[i].MarkupPercent = nil
		input.Models[i].Version = 1
	}
	var resale []credits.PlannedPrice
	decodeBillingResponse(t, request("POST", path+"/preview", "admin", input, 200), &resale)
	if len(resale) != 2 || resale[0].Rules[0].Rate != "7560000" || resale[0].Rules[0].Cost.Rate != "0.036" ||
		resale[0].Rules[0].Sale == nil || resale[0].Rules[0].Sale.Rates.Rate != "0.378" {
		t.Fatalf("bulk preview changed cost or calculated incorrectly: %+v", resale)
	}
	request("PUT", path, "user", input, 403)
	request("PUT", path, "admin", input, 200)
	input.Models[0].Version++
	request("PUT", path, "admin", input, 409)
	decodeBillingResponse(t, request("GET", prices, "admin", nil, 200), &response)
	for _, item := range response.Items {
		if item.ConnectionID == conn.ID && (item.Version != 2 || item.Price.Rules[0].Cost == nil ||
			item.Price.Rules[0].Sale == nil || item.Price.Rules[0].Sale.Rates.Currency != "CNY") {
			t.Fatal("stale batch changed a model or removed cost", item)
		}
	}
}

func serveProviderPricingFixture(t *testing.T, handler http.Handler, marker string) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:18443")
	mustProvider(t, err)
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	defer server.Close()
	go server.Serve(listener)
	t.Log("Provider pricing browser fixture ready on 18443")
	for range 600 {
		if _, err := os.Stat(marker); err == nil {
			return
		}
		time.Sleep(time.Second)
	}
	t.Fatal("browser fixture timed out")
}

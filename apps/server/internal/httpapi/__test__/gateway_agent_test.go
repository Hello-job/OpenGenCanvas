package httpapitest

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/platform"
)

func testGatewayCredits(t *testing.T, ctx context.Context, s *agent.Service,
	request agentRecoveryRequest, token, admin string,
) {
	const sku = "fixture-chat"
	var posts atomic.Int32
	var visible, late, retailReceipts atomic.Bool
	visible.Store(true)
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer isolated" {
			w.WriteHeader(401)
			return
		}
		switch r.URL.Path {
		case "/api/status":
			fmt.Fprint(w, `{"success":true,"data":{"quota_per_unit":500000}}`)
		case "/v1/models":
			if !visible.Load() {
				fmt.Fprint(w, `{"object":"list","data":[]}`)
				return
			}
			fmt.Fprint(w, `{"object":"list","data":[{"id":"fixture-chat","supported_endpoint_types":["openai"]}]}`)
		case "/v1/chat/completions":
			var body struct {
				Model  string
				Stream bool
			}
			if r.Method != "POST" || json.NewDecoder(r.Body).Decode(&body) != nil || body.Model != sku || !body.Stream {
				t.Error("unexpected gateway request")
				w.WriteHeader(400)
				return
			}
			id := posts.Add(1)
			w.Header().Set("X-Oneapi-Request-Id", fmt.Sprintf("fixture-%d", id))
			w.Header().Set("Content-Type", "text/event-stream")
			resp := recoverySSE(map[string]any{"content": "Gateway reply"}, "stop")
			defer resp.Body.Close()
			_, _ = io.Copy(w, resp.Body)
		case "/api/log/token":
			data := []map[string]any{
				{"request_id": "fixture-1", "model_name": sku, "type": 2, "quota": 500},

				{"request_id": "fixture-6", "model_name": sku, "type": 2, "quota": 500},
				{"request_id": "fixture-5", "model_name": sku, "type": 2, "quota": 30000},
				{"request_id": "unrelated", "model_name": sku, "type": 2, "quota": 999999},
			}
			if retailReceipts.Load() {
				data = append(data,
					map[string]any{"request_id": "fixture-3", "model_name": sku, "type": 2, "quota": 10000},
					map[string]any{"request_id": "fixture-4", "model_name": sku, "type": 2, "quota": 30000})
			}
			if late.Load() {
				data = append(data, map[string]any{
					"request_id": "fixture-2", "model_name": sku, "type": 2, "quota": 500,
				})
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "data": data})
		default:
			w.WriteHeader(404)
		}
	}))
	defer gw.Close()
	client, err := newapi.New(gw.URL, "isolated")
	if err != nil {
		t.Fatal(err)
	}
	s.Gateway = client
	mustProvider(t, s.Models.BootstrapChannel(ctx, client, "isolated"))
	wallets := credits.Service{DB: s.DB.ORM, Models: s.Models}
	terms := `{"cnyPerCredit":"10","cnyPerUsd":"7","markupPercent":"20"}`
	if err = s.DB.ORM.Exec("UPDATE platform_settings SET value=? WHERE key='credit_pricing'", terms).Error; err != nil {
		t.Fatal(err)
	}
	request("PUT", "/api/v1/admin/credits/sales", fixtureSalesRates(1, "", "700000"), admin, true, 200)
	syncModels := func() {
		t.Helper()
		if err := wallets.SyncGateway(ctx, client, 1250, 0); err != nil {
			t.Fatal(err)
		}
	}
	syncModels()
	syncModels()
	s.Models.Deployment = client
	prices, err := wallets.Prices(ctx, "agent-test-billing-admin")
	mustProvider(t, err)
	for _, row := range prices {
		if row.ConnectionID == models.GatewayConnectionID {
			listFixture(t, &wallets, "agent-test-billing-admin", row.Model.ID, row.Version)
		}
	}
	yes, no := true, false
	_, err = s.Models.SaveConnection(ctx, models.GatewayConnectionID, models.ConnectionInput{
		Name: "legacy fixture", Provider: "openai-compatible", BaseURL: client.ChatBaseURL(), APIKey: "isolated",
		Enabled: &yes, NewAPIReceipts: &no, Version: 1,
	})
	if err != models.ErrInvalid {
		t.Fatal("cannot disable receipts while selling receipt conversion", err)
	}
	var catalog struct{ Models []models.ChatModel }
	decodeBillingResponse(t, request("GET", "/api/v1/agent/models", nil, token, false, 200), &catalog)
	if len(catalog.Models) != 2 {
		t.Fatal(catalog)
	}
	model := catalog.Models[0]
	if model.Name != sku {
		model = catalog.Models[1]
	}
	if model.Name != sku || model.Revision != "chat-v1:1" {
		t.Fatal(catalog)
	}
	var policy platform.PolicySetting
	const route = "/api/v1/admin/settings/runtime-policy"
	decodeBillingResponse(t, request("GET", route, nil, admin, false, 200), &policy)
	policy.Policy.CreditBillingMode = "enforced"
	var projection credits.BillingImpact
	decodeBillingResponse(t, request("GET", "/api/v1/admin/settings/billing-impact",
		nil, admin, false, 200), &projection)
	change := runtimePolicyPayload(policy)
	change["preview"] = projection.Preview
	request("PUT", route, change, admin, true, 200)
	const wallet = "/api/v1/scopes/personal:agent-test-user/credits"
	overview := func() credits.Account {
		t.Helper()
		var v credits.Overview
		decodeBillingResponse(t, request("GET", wallet, nil, token, false, 200), &v)
		return v.Accounts[0]
	}
	const path = "/api/v1/agent/runs"
	blocked := agent.Input{RequestID: "1714b64a-944f-4c71-b722-7a1635f09139", ModelID: model.ID,
		ModelRevision: model.Revision, Text: "Hello"}
	assertBillingError(t, request("POST", path, blocked, token, true, 422), "credit_insufficient")
	if posts.Load() != 0 {
		t.Fatal("unfunded call reached the gateway")
	}
	const adminPath = "/api/v1/admin/credits/scopes/personal:agent-test-user"
	request("POST", adminPath+"/adjustments", credits.Mutation{Version: 1, Amount: "50000", Reason: "gateway test",
		RequestID: "1714b64a-944f-4c71-b722-7a1635f09140"}, admin, true, 200)
	if err = s.Queue.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer s.Queue.StopAndCancel(context.Background())
	run := func(id string) (agent.Input, agent.Detail) {
		t.Helper()
		in := agent.Input{RequestID: id, ModelID: model.ID, ModelRevision: model.Revision, Text: "Hello"}
		var accepted agent.Run
		decodeBillingResponse(t, request("POST", path, in, token, true, 202), &accepted)
		until := time.Now().Add(20 * time.Second)
		for time.Now().Before(until) {
			var detail agent.Detail
			decodeBillingResponse(t, request("GET", path+"/"+accepted.ID, nil, token, false, 200), &detail)
			if detail.Run.Status == "succeeded" {
				return in, detail
			}
			if detail.Run.Status != "queued" && detail.Run.Status != "running" {
				t.Fatal(detail.Run.Status, detail.Run.ErrorCode)
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("gateway run timed out")
		return in, agent.Detail{}
	}
	in, first := run("1714b64a-944f-4c71-b722-7a1635f09141")
	assertCreditReceipt(t, first.Run.Billing, "enforced", "settled", "840")
	var replay agent.Run
	decodeBillingResponse(t, request("POST", path, in, token, true, 202), &replay)
	if replay.ID != first.Run.ID || posts.Load() != 1 || overview().Available != 49160 || overview().Reserved != 0 {
		t.Fatal("incorrect settlement or replay")
	}
	audit := request("GET", adminPath+"/executions", nil, admin, false, 200)
	if !strings.Contains(audit.Body.String(), `"requestId":"fixture-1"`) {
		t.Fatal("missing gateway audit receipt")
	}
	_, pending := run("1714b64a-944f-4c71-b722-7a1635f09142")
	if pending.Run.Billing.State != "uncertain" || overview().Reserved != 0 ||
		overview().Available != 49160 || posts.Load() != 2 {
		t.Fatal("missing receipt changed wallet")
	}
	priceURL := "/api/v1/admin/credits/prices/" + model.ID + "/gateway"
	tariff := credits.GatewayPriceInput{Version: 1, TemplateRevision: model.Revision, Mode: "fixed", FixedMinor: "2000"}
	request("PUT", priceURL, tariff, token, true, 403)
	request("PUT", priceURL, tariff, admin, true, 200)
	request("PUT", priceURL, tariff, admin, true, 409)
	syncModels()
	late.Store(true)
	for range 2 {
		if err := s.RefreshGatewayReceipts(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if overview().Reserved != 0 || overview().Available != 48320 || posts.Load() != 2 {
		t.Fatal("late receipt replay")
	}
	_, fixed := run("1714b64a-944f-4c71-b722-7a1635f09143")
	assertCreditReceipt(t, fixed.Run.Billing, "enforced", "settled", "2000")
	tariff.Version, tariff.Mode, tariff.FixedMinor = 2, "free", ""
	var gratis credits.Price
	decodeBillingResponse(t, request("PUT", priceURL, tariff, admin, true, 200), &gratis)
	if len(gratis.Rules) == 0 || !gratis.Rules[0].Free {
		t.Fatal("free gateway price must be marked free")
	}
	syncModels()
	_, free := run("1714b64a-944f-4c71-b722-7a1635f09144")
	assertCreditReceipt(t, free.Run.Billing, "enforced", "settled", "0")
	retailReceipts.Store(true)
	for range 2 {
		if err := s.RefreshGatewayReceipts(ctx); err != nil {
			t.Fatal(err)
		}
	}
	audit = request("GET", adminPath+"/executions", nil, admin, false, 200)
	if !strings.Contains(audit.Body.String(), `"requestId":"fixture-3"`) ||
		!strings.Contains(audit.Body.String(), `"requestId":"fixture-4"`) {
		t.Fatal("missing late retail evidence")
	}
	if overview().Available != 46320 || overview().Reserved != 0 {
		t.Fatal("retail override did not settle once")
	}
	tariff.Version, tariff.Mode = 3, "gateway"
	request("PUT", priceURL, tariff, admin, true, 200)
	platformRates := credits.PriceInput{Version: 4, TemplateRevision: model.Revision, ReplaceReceiptPricing: true,
		Rules: []credits.Rule{{Action: "inference", When: map[string]any{}, Unit: "request", Rate: "750"},
			{Action: "compaction", When: map[string]any{}, Unit: "request", Rate: "250"}}}
	ordinaryPriceURL := strings.TrimSuffix(priceURL, "/gateway")
	request("PUT", ordinaryPriceURL, platformRates, admin, true, 200)
	syncModels()
	request("PUT", ordinaryPriceURL, platformRates, admin, true, 409)

	var savedPrices struct{ Items []credits.PriceModel }
	decodeBillingResponse(t, request("GET", "/api/v1/admin/credits/prices", nil, admin, false, 200), &savedPrices)
	rates := map[string]string{}
	for _, item := range savedPrices.Items {
		if item.Model.ID == model.ID && item.Price != nil {
			for _, rule := range item.Price.Rules {
				rates[rule.Action] = rule.Rate
			}
		}
	}
	if rates["inference"] != "750" || rates["compaction"] != "250" {
		t.Fatal("directory refresh replaced channel retail prices")
	}

	_, retail := run("1714b64a-944f-4c71-b722-7a1635f09146")
	assertCreditReceipt(t, retail.Run.Billing, "enforced", "settled", "750")

	conversion := credits.GatewayPriceInput{Version: 5, TemplateRevision: model.Revision, Mode: "gateway",
		ReserveMinor: "2500", QuotaPerUSD: 500000, MultiplierBPS: 12500}
	request("PUT", priceURL, conversion, admin, true, 200)
	request("PUT", priceURL, conversion, admin, true, 409)
	const globalPath = "/api/v1/admin/credits/pricing-policy"
	var global credits.GlobalPolicy
	decodeBillingResponse(t, request("GET", globalPath, nil, admin, false, 200), &global)
	global.Policy.CNYPerUSD = ""
	request("POST", globalPath+"/preview", global, admin, true, 400)
	syncModels()
	_, converted := run("1714b64a-944f-4c71-b722-7a1635f09147")
	assertCreditReceipt(t, converted.Run.Billing, "enforced", "settled", "1050")
	visible.Store(false)
	syncModels()
	decodeBillingResponse(t, request("GET", "/api/v1/agent/models", nil, token, false, 200), &catalog)
	if len(catalog.Models) != 1 || catalog.Models[0].Name != "DeepSeek fixture" {
		t.Fatal("removing a gateway model should preserve the independent channel")
	}
	model = catalog.Models[0]
	var partnerCalls atomic.Int32
	s.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != "https://api.deepseek.com/v1/chat/completions" ||
			req.Header.Get("Authorization") != "Bearer fixture-key-never-expose" {
			t.Error("independent channel used the wrong endpoint or credential")
			return &http.Response{StatusCode: 401, Body: http.NoBody}, nil
		}
		partnerCalls.Add(1)
		return recoverySSE(map[string]any{"content": "Partner reply"}, "stop"), nil
	})}
	_, partner := run("1714b64a-944f-4c71-b722-7a1635f09145")
	assertCreditReceipt(t, partner.Run.Billing, "enforced", "settled", "1250")
	if partnerCalls.Load() != 1 || posts.Load() != 6 {
		t.Fatal("wrong channel dispatched")
	}

}

package httpapitest

import (
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

func testMeteredMediaCredits(t *testing.T, request func(string, string, string, any, int) *httptest.ResponseRecorder,
	uid func() string, scopeID string, model models.PublicModel, makeInput func(string) generation.Input,
	wait func(string, string) generation.Task, scenario, posts *atomic.Int32,
) {
	t.Helper()
	defer scenario.Store(0)
	pricePath := "/api/v1/admin/credits/prices/" + model.ID
	mediaPath := "/api/v1/image-tasks"
	scopePath := "/api/v1/scopes/" + url.PathEscape(scopeID)
	adminPath := "/api/v1/admin/credits/scopes/" + url.PathEscape(scopeID)

	in := makeInput("metered shadow accepted using a frozen revision")
	publishDraft := credits.PriceInput{Version: 5, TemplateRevision: model.Revision}
	cached := "40000"
	publishDraft.Rules = []credits.Rule{{
		Unit: "token", Rate: "0",
		Sale: &credits.CurrencySale{
			// One yuan maps to 20,000 minor units in this small-wallet fixture.
			CNYPerCredit: "50",
			Rates: gateway.SupplierRates{
				Currency: "CNY", TokenBasis: "tokens_per_currency",
				Input: "10000", Output: "5000", CachedInput: &cached,
			},
		},
	}}
	input, output, cache := int64(120), int64(40), int64(20)
	sample := credits.PriceSample{TemplateRevision: model.Revision, Parameters: in.Parameters}
	preview := credits.PricePreviewInput{
		PriceSample: sample, Rules: publishDraft.Rules, Action: "generation",
		Usage: &credits.TokenUsage{Input: &input, Output: &output, CachedInput: &cache},
	}
	startPosts := posts.Load()
	request("POST", pricePath+"/preview", "owner", preview, 403)
	request("POST", pricePath+"/supplier-quote", "owner", sample, 403)
	var estimate credits.PricePreview
	decodeBillingResponse(t, request("POST", pricePath+"/preview", "outside", preview, 200), &estimate)
	if estimate.Amount == nil || *estimate.Amount != "370" || estimate.Unit != "token" {
		t.Fatal("incorrect draft estimate", estimate)
	}
	response := request("GET", "/api/v1/admin/credits/prices", "outside", nil, 200).Body.String()
	if !strings.Contains(response, `"connectionName":"Scoped generation fixture"`) ||
		strings.Contains(response, "scope-frozen-fixture-key") {
		t.Fatal("provider pricing metadata missing or exposing credentials")
	}
	var supplier apimart.AccountQuote
	decodeBillingResponse(t, request("POST", pricePath+"/supplier-quote", "outside", sample, 200), &supplier)
	if supplier.TotalUSD != "0.036" || supplier.Source != "membership" || posts.Load() != startPosts {
		t.Fatal("account quote generated content or used an incorrect source", supplier)
	}
	request("PUT", pricePath, "outside", publishDraft, 200)
	request("PUT", pricePath, "outside", publishDraft, 409)
	book := request("GET", "/api/v1/admin/credits/prices", "outside", nil, 200).Body.String()
	if !strings.Contains(book, `"tokenBasis":"tokens_per_currency"`) || !strings.Contains(book, `"input":"10000"`) {
		t.Fatal("the saved price must preserve the entered rate and basis")
	}
	quote := credits.QuoteInput{ScopeID: scopeID, ModelID: model.ID, TemplateRevision: model.Revision,
		Parameters: in.Parameters, Prompt: in.Prompt}
	assertBillingError(t, request("POST", "/api/v1/credit-quotes", "owner", quote, 422), "pricing_unavailable")

	request("PUT", "/api/v1/admin/credits/sales", "outside", fixtureSalesRates(1, "20000", ""), 200)
	scenario.Store(6)
	var task generation.Task
	decodeBillingResponse(t, request("POST", mediaPath, "owner", in, 201), &task)
	if task.Billing == nil || task.Billing.PricingStatus != "metered" || task.Billing.Amount != nil {
		t.Fatal("metered acceptance invented a quote", task.Billing)
	}
	publishDraft.Version++
	publishDraft.Rules[0].Sale.Rates.Input = "2000"
	publishDraft.Rules[0].Sale.CNYPerCredit = "100"
	request("PUT", "/api/v1/admin/credits/sales", "outside", fixtureSalesRates(2, "10000", ""), 200)
	request("PUT", pricePath, "outside", publishDraft, 200)
	scenario.Store(0)
	task = wait(task.ID, "succeeded")
	assertCreditReceipt(t, task.Billing, "shadow", "settled", "370")
	admin := request("GET", adminPath+"/executions", "outside", nil, 200).Body.String()
	userHistory := request("GET", scopePath+"/credit-executions", "owner", nil, 200).Body.String()
	if !strings.Contains(admin, `"amount":"0.032254"`) || !strings.Contains(admin, `"cachedInput":20`) ||
		strings.Contains(userHistory, "supplierBill") {
		t.Fatal("upstream bill is missing or exposed in the user receipt")
	}

	scenario.Store(7)
	decodeBillingResponse(t, request("POST", mediaPath, "owner", makeInput("successful but missing usage"), 201), &task)
	task = wait(task.ID, "succeeded")
	if task.Billing == nil || task.Billing.State != "uncertain" || task.Billing.Consumed != nil ||
		task.Billing.Reason != "token_usage_unavailable" {
		t.Fatal("missing usage fabricated a charge", task.Billing)
	}
	var executions credits.ExecutionPage
	decodeBillingResponse(t, request("GET", adminPath+"/executions?state=uncertain", "outside", nil, 200), &executions)
	if len(executions.Items) == 0 || executions.Items[0].ID != task.Billing.ID {
		t.Fatal("unexpected pending charge")
	}
	charge := executions.Items[0]
	check := credits.ReconcileInput{
		Version: charge.Version, RequestID: uid(), Outcome: "settled", Reason: "verified invoice",
	}
	checkPath := "/api/v1/admin/credits/executions/" + charge.ID + "/reconcile"
	request("POST", checkPath, "outside", check, 400)
	check.Consumed = "1070"
	request("POST", checkPath, "outside", check, 200)
	request("POST", checkPath, "outside", check, 200)

	const policyPath = "/api/v1/admin/settings/runtime-policy"
	var policy platform.PolicySetting
	decodeBillingResponse(t, request("GET", policyPath, "outside", nil, 200), &policy)
	policy.Policy.CreditBillingMode = "enforced"
	request("PUT", policyPath, "outside", reviewedPolicy(t, request, policy), 200)
	rejected := request("POST", mediaPath, "owner", makeInput("metered is shadow only"), 422)
	assertBillingError(t, rejected, "pricing_unavailable")
	var wallet credits.Overview
	decodeBillingResponse(t, request("GET", scopePath+"/credits", "owner", nil, 200), &wallet)
	if len(wallet.Accounts) != 1 || wallet.Accounts[0].Available != 7999 || wallet.Accounts[0].Reserved != 0 ||
		posts.Load() != startPosts+2 {
		t.Fatal("shadow metering changed the wallet or sent a duplicate request", wallet)
	}
	publishDraft.Version++
	publishDraft.Rules[0].Reserve = "5000"
	request("PUT", pricePath, "outside", publishDraft, 200)
	refs := 0
	var holdEstimate credits.Estimate
	estimateInput := credits.EstimateInput{Input: quote, ReferenceCount: &refs}
	decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", estimateInput, 200), &holdEstimate)
	if !holdEstimate.ReserveOnly || holdEstimate.Reserve != "5000" || holdEstimate.QuoteID != "" {
		t.Fatal(holdEstimate)
	}
	scenario.Store(6)
	metered := makeInput("Token hold and actual debit")
	estimateInput.Input.Prompt = metered.Prompt
	estimateInput.BindQuote = true
	decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", estimateInput, 200), &holdEstimate)
	if holdEstimate.QuoteID == "" || holdEstimate.ExpiresAt == nil || holdEstimate.Amount != "5000" {
		t.Fatal("missing bound reservation", holdEstimate)
	}
	metered.QuoteID = holdEstimate.QuoteID
	for i := 0; i < 2; i++ {
		var repeated credits.Estimate
		decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", estimateInput, 200), &repeated)
		if repeated.QuoteID != metered.QuoteID {
			t.Fatal("unchanged draft created another quote")
		}
	}
	// Equal inputs in two editor instances still need two independent authorizations.
	slot := estimateInput
	slot.DraftID = "8bcb1477-a726-49be-8b6f-6b1f9940d701"
	var separate credits.Estimate
	decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", slot, 200), &separate)
	if separate.QuoteID == "" || separate.QuoteID == metered.QuoteID {
		t.Fatal("draft id not isolated")
	}
	changed := makeInput(metered.Prompt + " changed")
	changed.QuoteID = metered.QuoteID
	assertBillingError(
		t,
		request("POST", mediaPath, "owner", approvedSubmission{changed, "submit"}, 409),
		"credit_quote_changed",
	)
	decodeBillingResponse(t, request("POST", mediaPath, "owner", approvedSubmission{metered, "submit"}, 201), &task)
	if task.Billing.Amount == nil || *task.Billing.Amount != "5000" ||
		task.Billing.QuoteID == nil || *task.Billing.QuoteID != metered.QuoteID {
		t.Fatal("missing Token hold", task.Billing)
	}
	var replay generation.Task
	decodeBillingResponse(t, request("POST", mediaPath, "owner", approvedSubmission{metered, "submit"}, 201), &replay)
	if replay.ID != task.ID {
		t.Fatal("duplicate Token task")
	}
	scenario.Store(0)
	task = wait(task.ID, "succeeded")
	assertCreditReceipt(t, task.Billing, "enforced", "settled", "585")
	changed = makeInput(metered.Prompt)
	changed.QuoteID = metered.QuoteID
	assertBillingError(
		t,
		request("POST", mediaPath, "owner", approvedSubmission{changed, "submit"}, 409),
		"credit_quote_changed",
	)
	var fresh credits.Estimate
	decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", estimateInput, 200), &fresh)
	if fresh.QuoteID == "" || fresh.QuoteID == metered.QuoteID || fresh.QuoteID == separate.QuoteID {
		t.Fatal("used quote returned to editor")
	}
	decodeBillingResponse(t, request("GET", scopePath+"/credits", "owner", nil, 200), &wallet)
	if wallet.Accounts[0].Available != 7414 || wallet.Accounts[0].Reserved != 0 {
		t.Fatal("incorrect Token settlement", wallet)
	}
	publishDraft.Version++
	publishDraft.Rules[0].Sale.Rates.Output = "1"
	request("PUT", pricePath, "outside", publishDraft, 200)
	decodeBillingResponse(
		t,
		request("POST", mediaPath, "owner", approvedSubmission{makeInput("over reserve"), "submit"}, 201),
		&task,
	)
	task = wait(task.ID, "succeeded")
	if task.Billing.State != "uncertain" || task.Billing.Consumed != nil ||
		task.Billing.Reason != "token_reservation_exceeded" {
		t.Fatal(task.Billing)
	}
	blocked := request("POST", mediaPath, "owner", makeInput("blocked by active hold"), 422)
	assertBillingError(t, blocked, "credit_insufficient")
	decodeBillingResponse(t, request("GET", adminPath+"/executions?state=uncertain", "outside", nil, 200), &executions)
	charge = executions.Items[0]
	check = credits.ReconcileInput{Version: charge.Version, RequestID: uid(),
		Outcome: "settled", Reason: "verified amount", Consumed: "5001"}
	checkPath = "/api/v1/admin/credits/executions/" + charge.ID + "/reconcile"
	request("POST", checkPath, "outside", check, 400)
	check.Consumed = "2000"
	request("POST", checkPath, "outside", check, 200)
	request("POST", checkPath, "outside", check, 200)
	decodeBillingResponse(t, request("GET", scopePath+"/credits", "owner", nil, 200), &wallet)
	if wallet.Accounts[0].Available != 5414 || wallet.Accounts[0].Reserved != 0 {
		t.Fatal("unbounded or duplicated reconciliation", wallet)
	}
	// A Token base and two independent item rates share one hold and settle once.
	publishDraft.Version++
	publishDraft.Rules[0].Reserve = "2001"
	publishDraft.Rules[0].Sale.Rates.Output = "5000"
	publishDraft.Rules[0].Items = []credits.ChargeItem{
		{Name: "派发", Meter: "request", SaleRate: "1000", CostRate: "0.007", Currency: "CNY"},
		{Name: "处理", Meter: "request", CostRate: "0.003", Currency: "CNY"},
	}
	request("PUT", pricePath, "owner", publishDraft, 403)
	request("PUT", pricePath, "outside", publishDraft, 200)
	request("PUT", pricePath, "outside", publishDraft, 409)
	estimateInput.BindQuote = false
	decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", estimateInput, 200), &holdEstimate)
	if holdEstimate.Reserve != "3001" {
		t.Fatal("compound hold", holdEstimate)
	}
	scenario.Store(6)
	composite := makeInput("Token with per-request extras")
	decodeBillingResponse(t, request("POST", mediaPath, "owner", composite, 201), &task)
	decodeBillingResponse(t, request("POST", mediaPath, "owner", composite, 201), &replay)
	if task.ID != replay.ID || task.Billing.Amount == nil || *task.Billing.Amount != "3001" {
		t.Fatal("compound admission", task.Billing)
	}
	publishDraft.Version++
	publishDraft.Rules[0].Items[0].SaleRate = "3000"
	request("PUT", pricePath, "outside", publishDraft, 200)
	scenario.Store(0)
	task = wait(task.ID, "succeeded")
	assertCreditReceipt(t, task.Billing, "enforced", "settled", "1585")
	decodeBillingResponse(t, request("GET", scopePath+"/credits", "owner", nil, 200), &wallet)
	if wallet.Accounts[0].Available != 3829 || wallet.Accounts[0].Reserved != 0 {
		t.Fatal("compound settlement", wallet)
	}
	decodeBillingResponse(t, request("GET", policyPath, "outside", nil, 200), &policy)
	// Use the real estimate, reservation, queue, upstream usage and settlement path.
	publishDraft.Version++
	program := &metering.Program{Plugin: "tokens",
		Formula: "(input_tokens + output_tokens * 3) / 1000000", Hold: "0.001", Estimate: "0.0003"}
	publishDraft.Rules = []credits.Rule{{Action: "generation", Unit: "expression", Rate: "0",
		Reserve: "2000", Program: program}}
	request("PUT", pricePath, "outside", publishDraft, 200)
	dynamic := makeInput("frozen dynamic tariff")
	estimateInput.Input.Prompt = dynamic.Prompt
	estimateInput.BindQuote = true
	var dynamicQuote credits.Estimate
	decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", estimateInput, 200),
		&dynamicQuote)
	if dynamicQuote.QuoteID == "" || dynamicQuote.Amount != "300" || dynamicQuote.Reserve != "1000" {
		t.Fatal("dynamic quote", dynamicQuote)
	}
	dynamic.QuoteID = dynamicQuote.QuoteID
	scenario.Store(6)
	decodeBillingResponse(t, request("POST", mediaPath, "owner", dynamic, 201), &task)
	decodeBillingResponse(t, request("POST", mediaPath, "owner", dynamic, 201), &replay)
	if task.ID != replay.ID || task.Billing.Amount == nil || *task.Billing.Amount != "1000" {
		t.Fatal("dynamic reservation", task.Billing)
	}
	publishDraft.Version++
	program.Formula = "output_tokens * 0.01"
	request("PUT", pricePath, "outside", publishDraft, 200)
	scenario.Store(0)
	task = wait(task.ID, "succeeded")
	assertCreditReceipt(t, task.Billing, "enforced", "settled", "240")
	decodeBillingResponse(t, request("GET", scopePath+"/credits", "owner", nil, 200), &wallet)
	if wallet.Accounts[0].Available != 3589 || wallet.Accounts[0].Reserved != 0 {
		t.Fatal("frozen expression settled incorrectly", wallet)
	}
	policy.Policy.CreditBillingMode = "shadow"
	request("PUT", policyPath, "outside", reviewedPolicy(t, request, policy), 200)
}

package httpapitest

import (
	"context"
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
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storefront"
)

func testAgentEnforcedCredits(
	t *testing.T,
	ctx context.Context,
	service *agent.Service,
	request func(string, string, any, string, bool, int) *httptest.ResponseRecorder,
	token, adminToken, modelID, revision string, logical bool,
) {
	t.Helper()
	const settingsPath = "/api/v1/admin/settings/runtime-policy"
	const walletPath = "/api/v1/scopes/personal:agent-test-user/credits"
	const adminPath = "/api/v1/admin/credits/scopes/personal:agent-test-user"
	const runPath = "/api/v1/agent/runs"
	const preferencePath = "/api/v1/agent/run-budget-preference"
	var posts atomic.Int32
	var loseResponse atomic.Bool
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		posts.Add(1)
		if loseResponse.Load() {
			return nil, io.ErrUnexpectedEOF
		}
		if logical {
			if req.URL.Host == "api.deepseek.com" {
				return &http.Response{StatusCode: 429, Header: http.Header{},
					Body: io.NopCloser(strings.NewReader("{}"))}, nil
			}
			if req.URL.Host != "second.example.org" || req.Header.Get("Authorization") != "Bearer backup-fixture" {
				t.Error("incorrect backup connection")
			}
		}
		return recoverySSE(map[string]any{"content": "Confirmed model response"}, "stop"), nil
	})}
	var policy platform.PolicySetting
	decodeBillingResponse(t, request("GET", settingsPath, nil, adminToken, false, 200), &policy)
	policy.Policy.CreditBillingMode = "enforced"
	payload := runtimePolicyPayload(policy)
	request("PUT", settingsPath, payload, adminToken, true, 409)
	var review credits.BillingImpact
	request("GET", "/api/v1/admin/settings/billing-impact", nil, token, false, 403)
	decodeBillingResponse(
		t,
		request("GET", "/api/v1/admin/settings/billing-impact", nil, adminToken, false, 200),
		&review,
	)
	if review.Version != policy.Version || review.Preview == "" || len(review.Groups) == 0 ||
		review.Groups[0].Budget != "20000" {
		t.Fatal("missing billing projection", review)
	}
	payload["preview"] = "stale"
	request("PUT", settingsPath, payload, adminToken, true, 409)
	payload["preview"] = review.Preview
	changedPolicy := policy.Policy
	changedPolicy.Task.AgentModelCalls++
	payload["policy"] = changedPolicy
	request("PUT", settingsPath, payload, adminToken, true, 409)
	payload["policy"] = policy.Policy
	request("PUT", settingsPath, payload, adminToken, true, 200)
	readLimit := func(cookie string) string {
		var preference agent.RunBudgetPreference
		decodeBillingResponse(t, request("GET", preferencePath, nil, cookie, false, 200), &preference)
		return preference.RunLimit
	}
	saveLimit := func(value string) {
		t.Helper()
		var saved agent.RunBudgetPreference
		response := request("PUT", preferencePath, agent.RunBudgetPreference{RunLimit: value}, token, true, 200)
		decodeBillingResponse(t, response, &saved)
		if saved.RunLimit != value || readLimit(token) != value {
			t.Fatal("Agent budget preference did not persist")
		}
	}
	request("GET", preferencePath, nil, "", false, 401)
	request("PUT", preferencePath, agent.RunBudgetPreference{RunLimit: "20000"}, token, false, 403)
	if readLimit(token) != "" {
		t.Fatal("an existing account should have no custom limit")
	}
	saveLimit("20000")
	request("PUT", preferencePath, agent.RunBudgetPreference{RunLimit: "9000000000000001"}, token, true, 400)
	request("PUT", preferencePath, map[string]any{
		"runLimit": "1", "userId": "agent-test-billing-admin",
	}, token, true, 400)
	if readLimit(adminToken) != "" || readLimit(token) != "20000" {
		t.Fatal("invalid updates changed the saved limit or another account")
	}
	in := agent.Input{
		RequestID: "1714b64a-944f-4c71-b722-7a1635f01140", ModelID: modelID,
		ModelRevision: revision, Text: "Reply in one sentence",
	}
	assertBillingError(t, request("POST", runPath, in, token, true, 422), "credit_insufficient")
	wallet := func(available, reserved int64) credits.Overview {
		t.Helper()
		var value credits.Overview
		decodeBillingResponse(t, request("GET", walletPath, nil, token, false, 200), &value)
		if len(value.Accounts) != 1 ||
			value.Accounts[0].Available != available || value.Accounts[0].Reserved != reserved {
			t.Fatalf("unexpected Agent wallet %+v", value)
		}
		return value
	}
	balance := wallet(0, 0)
	request("POST", adminPath+"/adjustments", credits.Mutation{
		RequestID: "1714b64a-944f-4c71-b722-7a1635f01141", Version: balance.Version,
		Amount: "30000", Reason: "isolated Agent billing fixture",
	}, adminToken, true, 200)
	zero := 0
	preview := func(raw string) credits.Estimate {
		var v credits.Estimate
		decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", credits.EstimateInput{
			AgentBudget:    true,
			AgentRequestID: in.RequestID,
			ReferenceCount: &zero,
			RunLimit:       raw,
			Input: credits.QuoteInput{
				ScopeID:          "personal:agent-test-user",
				ModelID:          modelID,
				TemplateRevision: revision,
			},
		}, token, true, 200), &v)
		return v
	}
	initial := preview("")
	if initial.Amount != "0" || initial.MinimumBalance != "1250" ||
		initial.Available != "30000" || initial.FirstCall != "1250" ||
		initial.BudgetPreview == "" ||
		preview("1250").Amount != "0" ||
		preview("25000").Amount != "0" {
		t.Fatalf("budget preview %+v", initial)
	}
	in.BudgetPreview = initial.BudgetPreview
	tooSmall := in
	tooSmall.RunLimit = "1249"
	assertBillingError(
		t,
		request("POST", runPath, approvedSubmission{tooSmall, "submit"}, token, true, 422),
		"credit_run_limit",
	)
	var accepted, replay agent.Run
	decodeBillingResponse(t, request("POST", runPath, approvedSubmission{in, "submit"}, token, true, 202), &accepted)
	wallet(30000, 0)
	saveLimit("15000")
	decodeBillingResponse(t, request("POST", runPath, in, token, true, 202), &replay)
	if replay.ID != accepted.ID {
		t.Fatal("retry created a new Agent run")
	}
	wallet(30000, 0)
	changed := in
	changed.RunLimit = "25000"
	request("POST", runPath, changed, token, true, 409)
	if !logical {
		testRunMediaLimit(t, ctx, service, accepted, modelID, revision)
	}
	if err := service.Queue.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer service.Queue.StopAndCancel(context.Background())
	wait := func(id string) agent.Detail {
		t.Helper()
		deadline := time.Now().Add(15 * time.Second)
		for time.Now().Before(deadline) {
			var detail agent.Detail
			decodeBillingResponse(t, request("GET", runPath+"/"+id, nil, token, false, 200), &detail)
			if detail.Run.Status != "queued" && detail.Run.Status != "running" {
				return detail
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("Agent billing fixture did not finish")
		return agent.Detail{}
	}
	detail := wait(accepted.ID)
	if detail.Run.Billing == nil || detail.Run.Billing.RunLimit != "20000" {
		t.Fatal("missing accepted turn ceiling")
	}
	wantPosts := int32(1)
	if logical {
		wantPosts++
	}
	if detail.Run.Status != "succeeded" || posts.Load() != wantPosts {
		t.Fatal("expected one completed model request", detail.Run.Status, detail.Run.ErrorCode)
	}
	assertCreditReceipt(t, detail.Run.Billing, "enforced", "settled", "1250")
	wallet(28750, 0)
	var history []models.RouteAttempt
	if err := service.DB.ORM.Order("attempt").Find(&history).Error; err != nil {
		t.Fatal(err)
	}
	if len(history) != int(wantPosts) || history[len(history)-1].Status != "succeeded" ||
		logical && history[0].Status != "rejected" {
		t.Fatalf("unexpected attempts %+v", history)
	}
	loseResponse.Store(true)
	in.RequestID = "1714b64a-944f-4c71-b722-7a1635f01142"
	var grouped credits.ExecutionPage
	decodeBillingResponse(
		t,
		request(
			"GET",
			"/api/v1/scopes/personal:agent-test-user/credit-executions?view=orders&state=settled",
			nil,
			token,
			false,
			200,
		),
		&grouped,
	)
	if len(grouped.Items) == 0 || !grouped.Items[0].IsBudget || len(grouped.Items[0].Details) == 0 ||
		grouped.Items[0].Consumed == nil ||
		*grouped.Items[0].Consumed != "1250" ||
		!grouped.Items[0].PayPerUse || grouped.Items[0].ReleasedAmount != "" {
		t.Fatalf("grouped orders %+v", grouped)
	}
	if grouped.Items[0].AgentSessionID != accepted.SessionID {
		t.Fatal("missing link to own session")
	}
	for _, child := range grouped.Items[0].Details {
		if child.Kind == "agent_model" &&
			(child.PricingUnit != "request" || child.SupplierEstimate != nil ||
				child.SupplierBill != nil || child.ChannelModelID != "") {
			t.Fatal("invalid user-facing model receipt", child.PricingUnit)
		}
	}
	for _, order := range grouped.Items {
		if order.Kind == "agent_model" || len(order.Reviews) > 0 {
			t.Fatal("duplicate or private details")
		}
	}
	estimate := preview("")
	if estimate.Amount != "0" || estimate.BudgetCeiling != "20000" || estimate.RunLimit != "15000" ||
		estimate.Available != "28750" {
		t.Fatalf("saved limit not reflected in preview %+v", estimate)
	}
	assertBillingError(t, request("POST", runPath, in, token, true, 409), "credit_confirmation_required")
	assertBillingError(
		t,
		request("POST", runPath, approvedSubmission{in, "submit"}, token, true, 409),
		"credit_quote_changed",
	)
	wallet(28750, 0)
	in.BudgetPreview = estimate.BudgetPreview
	var unknown agent.Run
	decodeBillingResponse(t, request("POST", runPath, in, token, true, 202), &unknown)
	detail = wait(unknown.ID)
	if detail.Run.Status != "uncertain" || detail.Run.Billing == nil ||
		detail.Run.Billing.State != "uncertain" || detail.Run.Billing.RunLimit != "15000" {
		t.Fatalf("unknown model request lost its budget: %+v", detail.Run.Billing)
	}
	wallet(28750, 0)
	if err := service.DB.ORM.Exec(
		"UPDATE credit_execution_charges SET created_at=now()-interval '25 hours' WHERE business_id=?",
		"run:"+unknown.ID,
	).Error; err != nil {
		t.Fatal(err)
	}
	var aged credits.ExecutionPage
	decodeBillingResponse(
		t,
		request("GET", adminPath+"/executions?heldMinutes=1440", nil, adminToken, false, 200),
		&aged,
	)
	if len(aged.Items) != 0 {
		t.Fatal("unconfirmed conversation created a wallet hold", aged)
	}
	var rows credits.ExecutionPage
	response := request("GET", adminPath+"/executions?state=uncertain", nil, adminToken, false, 200)
	decodeBillingResponse(t, response, &rows)
	for _, row := range rows.Items {
		if row.Kind != "agent_model" || row.ParentBusinessID == nil || *row.ParentBusinessID != "run:"+unknown.ID {
			continue
		}
		request("POST", "/api/v1/admin/credits/executions/"+row.ID+"/reconcile", credits.ReconcileInput{
			RequestID: "1714b64a-944f-4c71-b722-7a1635f01143", Version: row.Version,
			Outcome: "released", Reason: "isolated upstream confirmed no charge",
		}, adminToken, true, 200)
		break
	}
	wallet(28750, 0)
	assertCreditReceipt(t, wait(unknown.ID).Run.Billing, "enforced", "released", "0")
	if posts.Load() != wantPosts+1 {
		t.Fatal("unknown model request was repeated")
	}
	saveLimit("")
}

func logicalAgentFixture(t *testing.T, ctx context.Context, ms *storefront.Service, cs *credits.Service,
	primary string, config models.ChatConfig) (string, string) {
	t.Helper()
	enabled := true
	conn, err := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Backup", Provider: "openai-compatible",
		BaseURL: "https://second.example.org/v1", APIKey: "backup-fixture", Enabled: &enabled})
	if err != nil {
		t.Fatal(err)
	}
	upstream := "backup-id"
	backup, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID, TemplateID: models.ChatTemplateID,
		Name: "Backup chat", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	if err != nil {
		t.Fatal(err)
	}
	// Sorting and renaming must preserve active prices and existing chat selections.
	if err = ms.Reorder(ctx, []models.OrderItem{{ID: backup.ID, Version: 1}, {ID: primary, Version: 1}}); err != nil {
		t.Fatal(err)
	}
	if _, err = ms.SaveModel(ctx, backup.ID, models.ModelInput{Version: 2, ConnectionID: conn.ID,
		TemplateID: models.ChatTemplateID, Name: "Renamed", Enabled: &enabled, ChatConfig: &config}); err != nil {
		t.Fatal(err)
	}
	// Direct resolution requires a listed channel even when it will later
	// serve as the fallback for a logical model.
	price := credits.PriceInput{TemplateRevision: "chat-v1:1", Rules: []credits.Rule{
		{Action: "inference", When: map[string]any{}, Unit: "request", Rate: "1250"},
		{Action: "compaction", When: map[string]any{}, Unit: "request", Rate: "1250"},
	}}
	if _, err = cs.Publish(ctx, "agent-test-billing-admin", backup.ID, price); err != nil {
		t.Fatal(err)
	}
	listFixture(t, cs, "agent-test-billing-admin", backup.ID, 1)
	if _, err = ms.ResolveChat(ctx, backup.ID, "chat-v1:1"); err != nil {
		t.Fatal(err)
	}
	input := storefront.LogicalInput{Name: "Logical chat", PricePolicy: "unified", Routes: []storefront.LogicalRoute{
		{ChannelModelID: primary, Priority: 2, Weight: 1, Enabled: true},
		{ChannelModelID: backup.ID, Priority: 1, Weight: 1, Enabled: true},
	}}
	draft, err := ms.SaveLogical(ctx, "", input)
	if err != nil {
		t.Fatal(err)
	}
	price.TemplateRevision = draft.Revision
	_, err = cs.Publish(ctx, "agent-test-billing-admin", draft.ID, price)
	if err != nil {
		t.Fatal(err)
	}
	input.Version, input.Enabled = draft.Version, true
	if _, err = ms.SaveLogical(ctx, draft.ID, input); err != nil {
		t.Fatal(err)
	}
	catalog, err := ms.PublicAgentChat(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, model := range catalog {
		if model.ID == draft.ID {
			return model.ID, model.Revision
		}
	}
	t.Fatal("logical chat missing from catalog")
	return "", ""
}

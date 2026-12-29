package httpapitest

import (
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/teams"
)

func testEnforcedCreditExecution(
	t *testing.T,
	db *database.DB,
	request func(string, string, string, any, int) *httptest.ResponseRecorder,
	uid func() string,
	scopeID string,
	model models.PublicModel,
	makeInput func(string) generation.Input,
	wait func(string, string) generation.Task,
	scenario, posts *atomic.Int32,
) {
	t.Helper()
	const policyPath = "/api/v1/admin/settings/runtime-policy"
	const generationPath = "/api/v1/image-tasks"
	creditPath := "/api/v1/scopes/" + url.PathEscape(scopeID) + "/credits"
	adminPath := "/api/v1/admin/credits/scopes/" + url.PathEscape(scopeID)
	var policy platform.PolicySetting
	decodeBillingResponse(t, request("GET", policyPath, "outside", nil, 200), &policy)
	setMode := func(mode string) {
		t.Helper()
		policy.Policy.CreditBillingMode = mode
		decodeBillingResponse(
			t,
			request("PUT", policyPath, "outside", reviewedPolicy(t, request, policy), 200),
			&policy,
		)
	}
	wallet := func(mode string, available, reserved int64) credits.Overview {
		t.Helper()
		var got credits.Overview
		decodeBillingResponse(t, request("GET", creditPath, "owner", nil, 200), &got)
		if got.BillingMode != mode || len(got.Accounts) != 1 ||
			got.Accounts[0].Available != available || got.Accounts[0].Reserved != reserved {
			t.Fatalf("expected %s wallet %d available / %d reserved, got %+v", mode, available, reserved, got)
		}
		return got
	}
	request("PUT", policyPath, "owner", runtimePolicyPayload(policy), 403)
	stale := policy
	setMode("enforced")
	request("PUT", policyPath, "outside", runtimePolicyPayload(stale), 409)
	startPosts := posts.Load()
	assertBillingError(t, request("POST", generationPath, "owner", makeInput("enforced missing price"), 422),
		"pricing_unavailable")
	pricePath := "/api/v1/admin/credits/prices/" + model.ID
	publish := func(version int64, rate string) {
		t.Helper()
		request("PUT", pricePath, "outside", credits.PriceInput{
			Version: version, TemplateRevision: model.Revision,
			Rules: []credits.Rule{{Unit: "request", Rate: rate}},
		}, 200)
	}
	publish(3, "1501")
	assertBillingError(
		t,
		request(
			"POST",
			generationPath,
			"owner",
			approvedSubmission{makeInput("enforced insufficient funds"), "submit"},
			422,
		),
		"credit_insufficient",
	)
	if posts.Load() != startPosts {
		t.Fatal("rejected request reached the provider")
	}

	balance := wallet("enforced", 0, 0)
	request("POST", adminPath+"/adjustments", "outside", credits.Mutation{
		RequestID: uid(), Version: balance.Version, Amount: "10000", Reason: "isolated billing fixture",
	}, 200)
	in := makeInput("enforced accepted and repriced")
	if err := db.ORM.Exec(`
		CREATE FUNCTION reject_enforced_enqueue() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'queue rejected'; END $$;
		CREATE TRIGGER reject_enforced_enqueue BEFORE INSERT ON river_job
		FOR EACH ROW EXECUTE FUNCTION reject_enforced_enqueue()
	`).Error; err != nil {
		t.Fatal(err)
	}
	request("POST", generationPath, "owner", in, 500)
	dropTrigger := "DROP TRIGGER reject_enforced_enqueue ON river_job; DROP FUNCTION reject_enforced_enqueue()"
	if err := db.ORM.Exec(dropTrigger).Error; err != nil {
		t.Fatal(err)
	}
	wallet("enforced", 10000, 0)

	scenario.Store(6)
	var pending struct {
		Error        string
		Confirmation credits.ConfirmationRequired
	}
	decodeBillingResponse(t, request("POST", generationPath, "owner", in, 409), &pending)
	if pending.Error != "credit_confirmation_required" || pending.Confirmation.Amount != 1501 ||
		pending.Confirmation.ReserveOnly ||
		pending.Confirmation.Count != 1 || posts.Load() != startPosts {
		t.Fatal("expected exact confirmation without dispatch", pending)
	}
	wallet("enforced", 10000, 0)
	// Neither changed input nor an expired authorization may debit the wallet.
	changed := in
	changed.Prompt += " changed"
	request("POST", generationPath, "owner", approvedSubmission{changed, pending.Confirmation.ID}, 409)
	if err := db.ORM.Exec("UPDATE credit_confirmations SET expires_at=now() WHERE id=?",
		pending.Confirmation.ID).Error; err != nil {
		t.Fatal(err)
	}
	request("POST", generationPath, "owner", approvedSubmission{in, pending.Confirmation.ID}, 409)
	batch := generation.ImageToolInput{Count: 2, RequestID: uid(), ScopeID: scopeID, ModelID: model.ID,
		TemplateRevision: model.Revision, Prompt: "batch total", Parameters: in.Parameters}
	decodeBillingResponse(t, request("POST", "/api/v1/tools/image-generator/tasks", "owner", batch, 409), &pending)
	if pending.Confirmation.Count != 2 || pending.Confirmation.Amount != 3002 || pending.Confirmation.ReserveOnly {
		t.Fatal("wrong batch total", pending)
	}
	wallet("enforced", 10000, 0)
	var accepted generation.Task
	decodeBillingResponse(t, request("POST", generationPath, "owner", approvedSubmission{in, "submit"}, 201), &accepted)
	wallet("enforced", 8499, 1501)
	var replay generation.Task
	decodeBillingResponse(t, request("POST", generationPath, "owner", approvedSubmission{in, "submit"}, 201), &replay)
	if replay.ID != accepted.ID {
		t.Fatal("request replay accepted a different generation")
	}
	wallet("enforced", 8499, 1501)
	publish(4, "3000")
	setMode("shadow")
	scenario.Store(0)
	succeeded := wait(accepted.ID, "succeeded")
	assertCreditReceipt(t, succeeded.Billing, "enforced", "settled", "1501")
	wallet("shadow", 8499, 0)
	if posts.Load() != startPosts+1 {
		t.Fatal("provider POST was repeated")
	}

	setMode("enforced")
	scenario.Store(1)
	var rejected generation.Task
	decodeBillingResponse(t, request("POST", generationPath, "owner", makeInput("enforced rejected"), 201), &rejected)
	assertCreditReceipt(t, wait(rejected.ID, "failed").Billing, "enforced", "released", "0")
	wallet("enforced", 8499, 0)

	scenario.Store(2)
	var unknown generation.Task
	decodeBillingResponse(t, request("POST", generationPath, "owner", makeInput("enforced unknown"), 201), &unknown)
	unknown = wait(unknown.ID, "uncertain")
	if unknown.Billing == nil || unknown.Billing.State != "uncertain" || unknown.Billing.Consumed != nil {
		t.Fatal("unknown result was finalized", unknown.Billing)
	}
	wallet("enforced", 5499, 3000)
	var charge credits.ExecutionCharge
	if err := db.ORM.First(&charge, "id=?", unknown.Billing.ID).Error; err != nil {
		t.Fatal(err)
	}
	reconcilePath := "/api/v1/admin/credits/executions/" + charge.ID + "/reconcile"
	reconcile := credits.ReconcileInput{
		RequestID: uid(), Version: charge.Version, Outcome: "settled", Reason: "mock provider confirmed partial fee",
		Consumed: "4000",
	}
	request("POST", reconcilePath, "owner", reconcile, 403)
	request("POST", reconcilePath, "outside", reconcile, 400)
	wallet("enforced", 5499, 3000)
	reconcile.Consumed = "500"
	request("POST", reconcilePath, "outside", reconcile, 200)
	request("POST", reconcilePath, "outside", reconcile, 200)
	reconcile.Consumed = "600"
	request("POST", reconcilePath, "outside", reconcile, 409)
	wallet("enforced", 7999, 0)
	assertCreditReceipt(t, wait(unknown.ID, "uncertain").Billing, "enforced", "settled", "500")
	setMode("shadow")
	scenario.Store(0)
}

func decodeBillingResponse(t *testing.T, response *httptest.ResponseRecorder, into any) {
	t.Helper()
	if err := json.Unmarshal(response.Body.Bytes(), into); err != nil {
		t.Fatal(err)
	}
}

func testEnforcedTeamCredits(
	t *testing.T,
	request func(string, string, string, any, int) *httptest.ResponseRecorder,
	uid func() string,
	teamID, editorID string,
	model models.PublicModel,
	wait func(string, string) generation.Task,
	scenario *atomic.Int32,
) {
	t.Helper()
	policyPath := "/api/v1/admin/settings/runtime-policy"
	var policy platform.PolicySetting
	decodeBillingResponse(t, request("GET", policyPath, "outside", nil, 200), &policy)
	policy.Policy.CreditBillingMode = "enforced"
	decodeBillingResponse(t, request("PUT", policyPath, "outside", reviewedPolicy(t, request, policy), 200), &policy)

	teamScope := scope.TeamID(teamID)
	scopePath := "/api/v1/scopes/" + url.PathEscape(teamScope)
	adminPath := "/api/v1/admin/credits/scopes/" + url.PathEscape(teamScope)
	wallet := func(pool, available, reserved int64) credits.Overview {
		t.Helper()
		var got credits.Overview
		decodeBillingResponse(t, request("GET", scopePath+"/credits", "owner", nil, 200), &got)
		var editor credits.Account
		for _, account := range got.Accounts {
			if account.MemberID == "" && account.Available != pool {
				t.Fatalf("team pool %d, want %d", account.Available, pool)
			}
			if account.MemberID == editorID {
				editor = account
			}
		}
		if editor.Available != available || editor.Reserved != reserved {
			t.Fatalf("team member %+v, want %d available / %d reserved", editor, available, reserved)
		}
		return got
	}
	initial := wallet(0, 0, 0)
	request("POST", adminPath+"/adjustments", "outside", credits.Mutation{
		RequestID: uid(), Version: initial.Version, Amount: "7000", Reason: "isolated team credits",
	}, 200)
	funded := wallet(7000, 0, 0)
	request("POST", scopePath+"/credit-transfers", "owner", credits.Mutation{
		RequestID: uid(), Version: funded.Version, Amount: "4000", MemberID: editorID, Reason: "member allocation",
	}, 200)
	parameters := map[string]any{}
	for _, field := range model.Fields {
		parameters[field.Key] = field.Default
	}
	file := generation.ImageToolInput{
		Count: 2, RequestID: uid(), ScopeID: teamScope, ModelID: model.ID,
		TemplateRevision: model.Revision, Prompt: "team credit fixture", Parameters: parameters,
	}
	const path = "/api/v1/tools/image-generator/tasks"
	assertBillingError(
		t,
		request("POST", path, "editor", approvedSubmission{file, "submit"}, 422),
		"credit_insufficient",
	)
	wallet(3000, 4000, 0)

	scenario.Store(2)
	file.Count, file.RequestID = 1, uid()
	var accepted generation.ImageToolBatch
	decodeBillingResponse(t, request("POST", path, "editor", approvedSubmission{file, "submit"}, 201), &accepted)
	if len(accepted.Tasks) != 1 {
		t.Fatal("expected one accepted team task")
	}
	task := wait(accepted.Tasks[0].ID, "uncertain")
	wallet(3000, 1000, 3000)

	var team teams.Detail
	teamPath := "/api/v1/teams/" + teamID
	decodeBillingResponse(t, request("GET", teamPath, "owner", nil, 200), &team)
	request("PATCH", teamPath+"/members/"+editorID, "owner",
		map[string]any{"remove": true, "version": team.Team.Version}, 204)
	wallet(4000, 0, 3000)

	var list credits.ExecutionPage
	decodeBillingResponse(t, request("GET", adminPath+"/executions?state=uncertain", "outside", nil, 200), &list)
	if len(list.Items) != 1 || list.Items[0].ID != task.Billing.ID {
		t.Fatal("wrong team charge", list.Items)
	}
	request("POST", "/api/v1/admin/credits/executions/"+task.Billing.ID+"/reconcile", "outside",
		credits.ReconcileInput{
			RequestID: uid(), Version: list.Items[0].Version, Outcome: "released", Reason: "no generation confirmed",
		}, 200)
	wallet(7000, 0, 0)

	policy.Policy.CreditBillingMode = "shadow"
	request("PUT", policyPath, "outside", reviewedPolicy(t, request, policy), 200)
	scenario.Store(0)
}

func assertBillingError(t *testing.T, response *httptest.ResponseRecorder, code string) {
	t.Helper()
	if !strings.Contains(response.Body.String(), `"error":"`+code+`"`) {
		t.Fatal(response.Body.String())
	}
}

func assertCreditReceipt(t *testing.T, receipt *credits.Receipt, mode, state, consumed string) {
	t.Helper()
	if receipt == nil || receipt.Mode != mode || receipt.State != state ||
		receipt.Consumed == nil || *receipt.Consumed != consumed {
		t.Fatalf("expected %s %s receipt for %s, got %+v", mode, state, consumed, receipt)
	}
}

func runtimePolicyPayload(setting platform.PolicySetting) map[string]any {
	return map[string]any{"version": setting.Version, "policy": setting.Policy}
}

func reviewedPolicy(
	t *testing.T,
	request func(string, string, string, any, int) *httptest.ResponseRecorder,
	policy platform.PolicySetting,
) map[string]any {
	t.Helper()
	payload := runtimePolicyPayload(policy)
	if policy.Policy.CreditBillingMode == platform.CreditBillingEnforced {
		var impact credits.BillingImpact
		decodeBillingResponse(t, request("GET", "/api/v1/admin/settings/billing-impact", "outside", nil, 200), &impact)
		payload["preview"] = impact.Preview
	}
	return payload
}

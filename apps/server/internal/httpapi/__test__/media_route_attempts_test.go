package httpapitest

import (
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storefront"
)

func testMediaRouteAttempts(t *testing.T, db *database.DB,
	request func(string, string, string, any, int) *httptest.ResponseRecorder,
	uid func() string, scopeID, revision string,
	input func(models.PublicModel, string) generation.Input, wait func(string, string) generation.Task,
	scenario, posts *atomic.Int32, resumeRefusal chan<- struct{},
	afterBatch func(models.PublicModel, map[string]any),
) {
	const logicalPath = "/api/v1/admin/logical-models"
	const prices = "/api/v1/admin/credits/prices/"
	const policyPath = "/api/v1/admin/settings/runtime-policy"
	const tasks = "/api/v1/image-tasks"
	walletPath := "/api/v1/scopes/" + url.PathEscape(scopeID) + "/credits"
	wallet := func() credits.Overview {
		var out credits.Overview
		decodeBillingResponse(t, request("GET", walletPath, "owner", nil, 200), &out)
		return out
	}
	var policy platform.PolicySetting
	decodeBillingResponse(t, request("GET", policyPath, "outside", nil, 200), &policy)
	policy.Policy.CreditBillingMode = "enforced"
	decodeBillingResponse(t, request("PUT", policyPath, "outside", reviewedPolicy(t, request, policy), 200), &policy)
	defer func() {
		policy.Policy.CreditBillingMode = "shadow"
		request("PUT", policyPath, "outside", reviewedPolicy(t, request, policy), 200)
		scenario.Store(0)
	}()
	request("POST", "/api/v1/admin/credits/scopes/"+url.PathEscape(scopeID)+"/adjustments", "outside",
		credits.Mutation{Version: wallet().Version, RequestID: uid(), Amount: "10000", Reason: "route fixture"}, 200)
	start := wallet().Accounts[0]
	var firstConnection string
	add := func(key, cost string, priority int, direct, retail bool) storefront.LogicalRoute {
		var conn models.Connection
		decodeBillingResponse(t, request("POST", "/api/v1/admin/connections", "outside", models.ConnectionInput{
			ConcurrencyLimit: imagePtr(1), Name: "route " + cost, Provider: "apimart", APIKey: key,
			BaseURL: "https://api.apimart.ai/v1", Enabled: imagePtr(true),
		}, 200), &conn)
		if firstConnection == "" {
			firstConnection = conn.ID
		}
		var row models.Published
		decodeBillingResponse(t, request("POST", "/api/v1/admin/models", "outside", models.ModelInput{
			ConnectionID: conn.ID, TemplateID: "apimart:seedream-4.5", Enabled: imagePtr(true),
		}, 200), &row)
		if retail {
			request("PUT", prices+row.ID, "outside", credits.PriceInput{TemplateRevision: revision,
				Rules: []credits.Rule{{
					Unit: "request", Rate: "5000",
				}}}, 200)
			if direct {
				request(
					"POST",
					listingPath,
					"outside",
					batch(
						credits.ListingChange{
							ModelID:           row.ID,
							ChannelVersion:    row.Version,
							ConnectionVersion: conn.Version,
							TemplateRevision:  revision,
							Strategy:          "existing",
							PriceVersion:      1,
						},
					),
					200,
				)
			} else {
				request("PUT", "/api/v1/admin/gateway/procurement/"+row.ID, "outside",
					gateway.ProcurementInput{TemplateRevision: revision, Tiers: []gateway.ProcurementTier{{
						Action: "generation", When: map[string]any{}, Unit: "request",
						Cost: gateway.SupplierRates{Currency: "CNY", Rate: cost},
					}}}, 200)
			}
		}
		return storefront.LogicalRoute{ChannelModelID: row.ID, Priority: priority, Weight: 1, Enabled: true}
	}
	first := add("refused-fixture", "0.15", 100, false, true)
	second := add("scope-frozen-fixture-key", "0.23", 50, false, false)
	direct := add("scope-frozen-fixture-key", "0.35", 0, true, true)
	reprice := checkProcurement(t, request, second.ChannelModelID, revision)
	draft := storefront.LogicalInput{Name: "自动测试", PricePolicy: "unified",
		Routes: []storefront.LogicalRoute{first, second}}
	var logical storefront.LogicalModel
	decodeBillingResponse(t, request("POST", logicalPath, "outside", draft, 200), &logical)
	params := map[string]any{}
	for _, f := range logical.Model.Fields {
		params[f.Key] = f.Default
	}
	var trial credits.PricePreview
	decodeBillingResponse(t, request("POST", prices+logical.ID+"/preview", "outside", credits.PricePreviewInput{
		PriceSample: credits.PriceSample{TemplateRevision: logical.Model.Revision, Parameters: params},
		Action:      "generation", Rules: []credits.Rule{{Unit: "request", Rate: "2000"}},
	}, 200), &trial)
	if len(trial.Channels) != 2 || trial.Margin != nil {
		t.Fatal("missing draft channel comparison", trial)
	}
	for _, candidate := range trial.Channels {
		want := map[string]string{first.ChannelModelID: "0.15", second.ChannelModelID: "0.27"}[candidate.ChannelModelID]
		if candidate.SupplierEstimate == nil || candidate.SupplierEstimate.Amount != want || candidate.Margin == nil {
			t.Fatal("wrong procurement preview", candidate)
		}
	}
	request("PUT", prices+logical.ID, "outside", credits.PriceInput{
		TemplateRevision: logical.Model.Revision, Rules: []credits.Rule{{Unit: "request", Rate: "2000"}},
	}, 200)
	draft.Version, draft.Enabled = logical.Version, true
	decodeBillingResponse(t, request("PUT", logicalPath+"/"+logical.ID, "outside", draft, 200), &logical)
	var catalog struct{ Models []models.PublicModel }
	decodeBillingResponse(t, request("GET", "/api/v1/models", "owner", nil, 200), &catalog)
	var selected, explicit models.PublicModel
	for _, model := range catalog.Models {
		if model.ID == first.ChannelModelID || model.ID == second.ChannelModelID {
			t.Fatal("hidden route exposed")
		}
		if model.ID == direct.ChannelModelID {
			explicit = model
		}
		if model.ID == logical.ID {
			selected = model
		}
	}
	if selected.ID == "" || explicit.ID == "" {
		t.Fatal("logical model missing")
	}
	bind := func(in generation.Input, model models.PublicModel, amount string) string {
		t.Helper()
		refs := len(in.InputAssetIDs)
		quote := credits.EstimateInput{BindQuote: true, ReferenceCount: &refs, Input: credits.QuoteInput{
			ScopeID: in.ScopeID, ModelID: in.ModelID, TemplateRevision: in.TemplateRevision,
			Parameters: in.Parameters, InputAssetIDs: in.InputAssetIDs, Prompt: in.Prompt,
		}}
		var estimate credits.Estimate
		decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", "owner", quote, 200), &estimate)
		if estimate.QuoteID == "" || estimate.ExpiresAt == nil || estimate.Amount != amount {
			t.Fatal("missing bound quote", estimate)
		}
		changed := input(model, in.Prompt+" changed")
		changed.QuoteID = estimate.QuoteID
		request("POST", tasks, "owner", changed, 409)
		return estimate.QuoteID
	}
	run := func(status string) (generation.Task, []models.RouteAttempt, int32) {
		t.Helper()
		before := posts.Load()
		in := input(selected, "logical "+status)
		if status == "succeeded" {
			in.QuoteID = bind(in, selected, "2000")
		}
		var accepted, replay generation.Task
		decodeBillingResponse(t, request("POST", tasks, "owner", in, 201), &accepted)
		task := wait(accepted.ID, status)
		decodeBillingResponse(t, request("POST", tasks, "owner", in, 201), &replay)
		if task.ID != replay.ID || task.ModelID != logical.ID {
			t.Fatal("selection or request identity changed")
		}
		if in.QuoteID != "" {
			if task.Billing.QuoteID == nil || *task.Billing.QuoteID != in.QuoteID {
				t.Fatal("quote identity changed")
			}
			reused := input(selected, in.Prompt)
			reused.QuoteID = in.QuoteID
			request("POST", tasks, "owner", reused, 409)
		}
		var attempts []models.RouteAttempt
		if err := db.ORM.Where("business_id=?", "media:"+task.ID).Order("attempt").Find(&attempts).Error; err != nil {
			t.Fatal(err)
		}
		return task, attempts, posts.Load() - before
	}
	scenario.Store(0)
	task, attempts, count := run("succeeded")
	if count != 2 || len(attempts) != 2 || attempts[0].Status != "rejected" ||
		attempts[0].ChannelModelID != first.ChannelModelID ||
		attempts[1].Status != "succeeded" || attempts[1].ChannelModelID != second.ChannelModelID ||
		attempts[1].UpstreamRequestID == "" {
		t.Fatalf("unexpected route history: %+v (%d POSTs)", attempts, count)
	}
	assertCreditReceipt(t, task.Billing, "enforced", "settled", "2000")
	paid := wallet().Accounts[0]
	if paid.Available != start.Available-2000 || paid.Reserved != start.Reserved {
		t.Fatal("fallback charged more than once")
	}
	t.Run("upstream request details", func(t *testing.T) {
		logPath := "/api/v1/admin/api-call-logs/requests?business=" + url.QueryEscape("media:"+task.ID)
		request("GET", logPath+"&attempt=1", "owner", nil, 403)
		request("GET", logPath+"&attempt=1&kind=unknown", "outside", nil, 400)
		var denied, polled models.CallRequestPage
		reply := request("GET", logPath+"&attempt=1&kind=submit", "outside", nil, 200)
		decodeBillingResponse(t, reply, &denied)
		if len(denied.Rows) != 1 || denied.Rows[0].Method != "POST" || denied.Rows[0].StatusCode == nil ||
			*denied.Rows[0].StatusCode != 429 || strings.Contains(reply.Body.String(), "refused-fixture") {
			t.Fatalf("rejected request not isolated or exposed private metadata: %s", reply.Body)
		}
		decodeBillingResponse(t, request("GET", logPath+"&attempt=2&kind=poll", "outside", nil, 200), &polled)
		if len(polled.Rows) == 0 || polled.Rows[0].Method != "GET" || polled.Rows[0].StatusCode == nil ||
			*polled.Rows[0].StatusCode != 200 {
			t.Fatalf("missing successful poll: %+v", polled)
		}
	})
	t.Run("prior procurement receipt", func(t *testing.T) {
		const review = "/api/v1/admin/credits/provider-attempt-review"
		inReview := map[string]any{"items": []agent.ProviderAttemptRef{{ID: task.Billing.ID, Attempt: 1}}}
		request("POST", review, "owner", inReview, 403)
		var reviewed struct{ Items []agent.ProviderAttemptReview }
		decodeBillingResponse(t, request("POST", review, "outside", inReview, 200), &reviewed)
		var evidence credits.CostEvidence
		err := db.ORM.Where("charge_id=? AND attempt=1 AND confirmed", task.Billing.ID).Take(&evidence).Error
		if err != nil || len(reviewed.Items) != 1 || reviewed.Items[0].Status != "matched" ||
			evidence.ChannelID != first.ChannelModelID || evidence.Amount != "0.02" {
			t.Fatalf("original procurement missing: %+v %+v %v", reviewed, evidence, err)
		}
		if current := wallet().Accounts[0]; current.Available != paid.Available || current.Reserved != paid.Reserved {
			t.Fatal("prior receipt changed the wallet")
		}
	})
	t.Run("cross order reports", func(t *testing.T) {
		testCrossOrderReports(t, request, first.ChannelModelID, second.ChannelModelID, task)
	})

	reprice()
	var page credits.ExecutionPage
	path := "/api/v1/admin/credits/scopes/" + url.PathEscape(scopeID) + "/executions"
	decodeBillingResponse(t, request("GET", path, "outside", nil, 200), &page)
	if len(page.Items) == 0 || page.Items[0].ID != task.Billing.ID || page.Items[0].SupplierEstimate == nil ||
		page.Items[0].SupplierEstimate.Amount != "0.27" || len(page.Items[0].Attempts) != 2 ||
		page.Items[0].CostSource != "procurement" || page.Items[0].CostVersion != 1 ||
		page.Items[0].EstimatedMargin == nil {
		t.Fatal("missing actual channel cost")
	}

	var public credits.ExecutionPage
	path = "/api/v1/scopes/" + url.PathEscape(scopeID) + "/credit-executions"
	decodeBillingResponse(t, request("GET", path, "owner", nil, 200), &public)
	if len(public.Items) == 0 || public.Items[0].ID != task.Billing.ID || len(public.Items[0].Attempts) != 0 ||
		public.Items[0].SupplierEstimate != nil || public.Items[0].CostSource != "" ||
		public.Items[0].EstimatedMargin != nil {
		t.Fatal("private routing details exposed")
	}

	scenario.Store(8)
	task, attempts, count = run("uncertain")
	if count != 1 || len(attempts) != 1 || attempts[0].Status != "uncertain" || task.Billing.State != "uncertain" {
		t.Fatal("ambiguous dispatch retried or released", count, attempts, task.Billing)
	}
	testHoldReview(t, db, request, uid, scopeID, task.Billing.ID)
	held := wallet().Accounts[0]
	if held.Available != paid.Available-2000 || held.Reserved != paid.Reserved+2000 {
		t.Fatal("lost review hold")
	}

	// The backup was eligible at acceptance. Disable it before the first provider
	// returns a definite refusal. The reservation must be released without a retry.
	scenario.Store(9)
	before := posts.Load()
	var blocked generation.Task
	decodeBillingResponse(t, request("POST", tasks, "owner", input(selected, "disable backup"), 201), &blocked)
	func() {
		defer close(resumeRefusal)
		draft.Version = logical.Version
		draft.Routes[1].Enabled = false
		request("PUT", logicalPath+"/"+logical.ID, "outside", draft, 200)
	}()
	blocked = wait(blocked.ID, "failed")
	after := wallet().Accounts[0]
	if posts.Load() != before+1 || blocked.Billing.State != "released" ||
		after.Available != held.Available || after.Reserved != held.Reserved {
		t.Fatal("disabled backup reused or hold leaked")
	}

	checkFinance(t, request, logical.ID, second.ChannelModelID)
	request("PUT", "/api/v1/admin/gateway/procurement/"+direct.ChannelModelID, "outside",
		gateway.ProcurementInput{TemplateRevision: revision, Tiers: []gateway.ProcurementTier{}}, 200)
	scenario.Store(0)
	in := input(explicit, "direct quote")
	in.QuoteID = bind(in, explicit, "5000")
	var directTask generation.Task
	decodeBillingResponse(t, request("POST", tasks, "owner", in, 201), &directTask)
	directTask = wait(directTask.ID, "succeeded")
	assertCreditReceipt(t, directTask.Billing, "enforced", "settled", "5000")
	path = "/api/v1/admin/credits/scopes/" + url.PathEscape(scopeID) + "/executions"
	var directPage credits.ExecutionPage
	decodeBillingResponse(t, request("GET", path, "outside", nil, 200), &directPage)
	if len(directPage.Items) == 0 {
		t.Fatal("missing direct order")
	}
	order := directPage.Items[0]
	if order.SupplierEstimate != nil || order.CostSource != "procurement" || order.CostVersion != 1 {
		t.Fatal("explicitly unknown cost fell back to legacy tariff")
	}
	if order.ID != directTask.Billing.ID || order.ChannelModelID != explicit.ID || order.ChannelName != "route 0.35" ||
		order.UpstreamModel == "" || len(order.Attempts) != 1 || order.Attempts[0].ChannelModelID != explicit.ID {
		t.Fatal("direct snapshot mismatch")
	}
	request("POST", "/api/v1/admin/credits/scopes/"+url.PathEscape(scopeID)+"/adjustments", "outside",
		credits.Mutation{Version: wallet().Version, RequestID: uid(), Amount: "30000", Reason: "batch fixture"}, 200)
	request("PUT", prices+second.ChannelModelID, "outside", credits.PriceInput{
		TemplateRevision: revision, Rules: []credits.Rule{{Unit: "request", Rate: "3000"}}}, 200)
	second.Priority = first.Priority
	weighted := storefront.LogicalInput{Name: "逐项报价", Enabled: true, PricePolicy: "channel", RoutingMode: "request",
		Routes: []storefront.LogicalRoute{first, second}}
	var batchModel storefront.LogicalModel
	decodeBillingResponse(t, request("POST", logicalPath, "outside", weighted, 200), &batchModel)
	decodeBillingResponse(t, request("GET", "/api/v1/models", "owner", nil, 200), &catalog)
	for _, m := range catalog.Models {
		if m.ID == batchModel.ID {
			batchModel.Model = m
		}
	}
	testWeightedBatch(t, db, request, uid, wait, wallet, generation.ImageToolInput{
		ScopeID: scopeID, ModelID: batchModel.ID, TemplateRevision: batchModel.Model.Revision,
		Prompt: "four outputs", Parameters: params, Count: 4})
	weighted.Name = "退出后换线验收"
	weighted.Routes[1].Priority = 50
	var exitModel storefront.LogicalModel
	decodeBillingResponse(t, request("POST", logicalPath, "outside", weighted, 200), &exitModel)
	decodeBillingResponse(t, request("GET", "/api/v1/models", "editor", nil, 200), &catalog)
	for _, m := range catalog.Models {
		if m.ID == exitModel.ID {
			user := strings.TrimPrefix(scopeID, "personal:")
			session := agent.Session{ID: uid(), UserID: user, ModelID: first.ChannelModelID, Title: "capacity fixture"}
			if err := db.ORM.Create(&session).Error; err != nil {
				t.Fatal(err)
			}
			busy := agent.Run{ID: uid(), SessionID: session.ID, UserID: user, ModelID: first.ChannelModelID,
				ConnectionID: firstConnection, RequestID: uid(), InputHash: "fixture", Turn: 1, ModelRevision: revision,
				Status: "running", Phase: "starting", AgentID: "main", RecoveryAction: "none", WorkerMaxAttempts: 3,
				EncryptedSnapshot: []byte("fixture")}
			busy.RootRunID = busy.ID
			if err := db.ORM.Create(&busy).Error; err != nil {
				t.Fatal(err)
			}
			before := posts.Load()
			var queued generation.Task
			decodeBillingResponse(t, request("POST", tasks, "owner", input(m, "busy primary"), 201), &queued)
			done := wait(queued.ID, "succeeded")
			assertCreditReceipt(t, done.Billing, "enforced", "settled", "3000")
			var history credits.OrderAudit
			decodeBillingResponse(t, request("GET", "/api/v1/admin/credits/order-audit?order="+done.Billing.ID,
				"outside", nil, 200), &history)
			if posts.Load() != before+1 || len(history.Order.Attempts) != 2 ||
				history.Order.Attempts[0].Reason != "channel_busy" ||
				len(history.Steps) != 2 || history.Steps[0].Amount == nil || *history.Steps[0].Amount != 5000 ||
				history.Steps[1].ChannelID != second.ChannelModelID {
				t.Fatalf("busy route history: %+v", history.Steps)
			}
			if err := db.ORM.Model(&busy).Update("status", "succeeded").Error; err != nil {
				t.Fatal(err)
			}
			t.Run("team exit retry", func(t *testing.T) { afterBatch(m, params) })
			return
		}
	}
	t.Fatal("missing published team model")
}

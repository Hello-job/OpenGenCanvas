package httpapitest

import (
	"context"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"openmera.local/server/internal/agent"
	"openmera.local/server/internal/assets"
	"openmera.local/server/internal/credits"
	"openmera.local/server/internal/gateway"
	"openmera.local/server/internal/platform"
	"openmera.local/server/internal/storage"
)

func testAgentMeteredCredits(t *testing.T, ctx context.Context, service *agent.Service,
	request agentRecoveryRequest, token, adminToken, modelID string,
) {
	t.Helper()
	const runPath = "/api/v1/agent/runs"
	const scopePath = "/api/v1/scopes/personal:agent-test-user"
	const adminPath = "/api/v1/admin/credits/scopes/personal:agent-test-user"
	const modelRevision = "chat-v1:1"
	request("PUT", "/api/v1/admin/credits/sales", fixtureSalesRates(1, "", "1000000"), adminToken, true, 200)
	cached := "0.5"
	inference := &credits.CurrencySale{
		CNYPerCredit: "0.007", CNYPerUSD: "7",
		Rates: gateway.SupplierRates{Currency: "USD", Input: "2.0000005", Output: "3.99999875", CachedInput: &cached},
	}
	compaction := &credits.CurrencySale{
		CNYPerCredit: "0.007", CNYPerUSD: "7",
		Rates: gateway.SupplierRates{Currency: "USD", Rate: "0.00125"},
	}
	price := credits.PriceInput{Version: 1, TemplateRevision: modelRevision, Rules: []credits.Rule{
		{Action: "inference", Unit: "token", Rate: "0", Sale: inference},
		{Action: "compaction", Unit: "request", Rate: "0", Sale: compaction},
	}}
	request("PUT", "/api/v1/admin/credits/prices/"+modelID, price, adminToken, true, 200)

	var posts atomic.Int32
	service.Client = &http.Client{Transport: imageTransport(func(req *http.Request) (*http.Response, error) {
		if req.Method != http.MethodPost || req.URL.Path != "/v1/chat/completions" {
			t.Error("unexpected request for a generic provider")
		}
		if posts.Add(1) == 2 {
			return recoverySSE(map[string]any{"content": "No usage sent"}, "stop"), nil
		}
		stream := "data: " + `{"choices":[{"index":0,"delta":{"content":"Metered response"},"finish_reason":"stop"}]}` +
			"\n\ndata: " + `{"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":40,` +
			`"prompt_tokens_details":{"cached_tokens":20}}}` + "\n\ndata: [DONE]\n\n"
		return &http.Response{
			StatusCode: 200, Header: http.Header{"Content-Type": {"text/event-stream"}},
			Body: io.NopCloser(strings.NewReader(stream)),
		}, nil
	})}
	if err := service.Queue.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer service.Queue.StopAndCancel(context.Background())
	var documentID string
	run := func(id string) agent.Detail {
		t.Helper()
		in := agent.Input{RequestID: id, ModelID: modelID, ModelRevision: modelRevision, Text: "Reply in one sentence"}
		if documentID != "" {
			in.Parts = []agent.PromptPart{{Type: "text", Text: in.Text}, {Type: "file", FileID: documentID}}
			in.Text += "[file 1]"
		}
		var accepted agent.Run
		decodeBillingResponse(t, request("POST", runPath, in, token, true, 202), &accepted)
		deadline := time.Now().Add(15 * time.Second)
		for time.Now().Before(deadline) {
			var detail agent.Detail
			decodeBillingResponse(t, request("GET", runPath+"/"+accepted.ID, nil, token, false, 200), &detail)
			if detail.Run.Status == "succeeded" {
				return detail
			}
			if detail.Run.Status != "queued" && detail.Run.Status != "running" {
				t.Fatal("Agent did not complete successfully", detail.Run.Status, detail.Run.ErrorCode)
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("Agent metering did not finish")
		return agent.Detail{}
	}
	first := run("1714b64a-944f-4c71-b722-7a1635f01150")
	// The group overrides the base USD conversion. Round only after accumulating exact usage.
	assertCreditReceipt(t, first.Run.Billing, "shadow", "settled", "370")
	firstReceipts := request("GET", adminPath+"/executions", nil, adminToken, false, 200).Body.String()
	if !strings.Contains(firstReceipts, `"cachedInput":20`) {
		t.Fatal("nested cache usage was lost")
	}
	second := run("1714b64a-944f-4c71-b722-7a1635f01151")
	if second.Run.Billing == nil || second.Run.Billing.State != "uncertain" || second.Run.Billing.Consumed != nil {
		t.Fatal("missing usage was charged or treated as free", second.Run.Billing)
	}
	var wallet credits.Overview
	decodeBillingResponse(t, request("GET", scopePath+"/credits", nil, token, false, 200), &wallet)
	if len(wallet.Accounts) != 1 || wallet.Accounts[0].Available != 0 || wallet.Accounts[0].Reserved != 0 ||
		posts.Load() != 2 {
		t.Fatal("metered model calls touched the wallet or were repeated", wallet)
	}

	const policyPath = "/api/v1/admin/settings/runtime-policy"
	var policy platform.PolicySetting
	decodeBillingResponse(t, request("GET", policyPath, nil, adminToken, false, 200), &policy)
	policy.Policy.CreditBillingMode = "enforced"
	var projection credits.BillingImpact
	decodeBillingResponse(
		t,
		request("GET", "/api/v1/admin/settings/billing-impact", nil, adminToken, false, 200),
		&projection,
	)
	change := runtimePolicyPayload(policy)
	change["preview"] = projection.Preview
	request("PUT", policyPath, change, adminToken, true, 200)
	request("POST", adminPath+"/adjustments", credits.Mutation{
		RequestID: "1714b64a-944f-4c71-b722-7a1635f01155", Version: wallet.Version,
		Amount: "1000000000", Reason: "Token integration",
	}, adminToken, true, 200)
	zero := 0
	const requestID = "1714b64a-944f-4c71-b722-7a1635f01156"
	budgetInput := credits.EstimateInput{AgentBudget: true, AgentRequestID: "bad", ReferenceCount: &zero,
		Input: credits.QuoteInput{ScopeID: "personal:agent-test-user", ModelID: modelID,
			TemplateRevision: modelRevision}}
	request("POST", "/api/v1/credit-estimates", budgetInput, token, true, 400)
	store, err := storage.New(service.DB.ORM, service.Models, t.TempDir(), "")
	if err != nil {
		t.Fatal(err)
	}
	files := assets.Service{DB: service.DB.ORM, Storage: store}
	file, err := files.UploadAgentFile(
		ctx,
		"agent-test-user",
		"1714b64a-944f-4c71-b722-7a1635f01157",
		"brief.md",
		[]byte("A document for metered inference"),
	)
	if err != nil {
		t.Fatal(err)
	}
	documentID = file.ID
	budgetInput.AgentFileIDs = []string{file.ID}
	budgetInput.AgentPromptLength = len("Reply in one sentence[file 1]")
	budgetInput.AgentRequestID = requestID
	var budget credits.Estimate
	decodeBillingResponse(t, request("POST", "/api/v1/credit-estimates", budgetInput, token, true, 200), &budget)
	charged := run(requestID)
	assertCreditReceipt(t, charged.Run.Billing, "enforced", "settled", "370")
	if charged.Run.Billing.Amount == nil || budget.Amount != *charged.Run.Billing.Amount {
		t.Fatalf("estimated budget %v differs from reservation %v", budget, charged.Run.Billing)
	}
	decodeBillingResponse(t, request("GET", scopePath+"/credits", nil, token, false, 200), &wallet)
	if wallet.Accounts[0].Available != 999999630 || wallet.Accounts[0].Reserved != 0 || posts.Load() != 3 {
		t.Fatal("incorrect Agent Token settlement", wallet)
	}
}

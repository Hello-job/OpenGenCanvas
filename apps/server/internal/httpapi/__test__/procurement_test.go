package httpapitest

import (
	"net/http/httptest"
	"testing"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/gateway"
)

func checkProcurement(t *testing.T, request func(string, string, string, any, int) *httptest.ResponseRecorder,
	id, revision string) func() {
	t.Helper()
	path := "/api/v1/admin/gateway/procurement/" + id
	in := gateway.ProcurementInput{TemplateRevision: revision, Tiers: []gateway.ProcurementTier{{
		Action: "generation", When: map[string]any{}, Unit: "request",
		Cost: gateway.SupplierRates{Currency: "CNY", Rate: "0.27"},
	}}}
	request("PUT", path, "owner", in, 403)
	request("GET", path+"?version=1", "owner", nil, 403)
	request("PUT", path, "outside", in, 200)
	request("PUT", path, "outside", in, 409)
	return func() {
		in.Version = 1
		in.Tiers[0].Cost.Rate = "1.23"
		request("PUT", path, "outside", in, 200)
		var old gateway.Procurement
		decodeBillingResponse(t, request("GET", path+"?version=1", "outside", nil, 200), &old)
		if old.Version != 1 || len(old.Tiers) != 1 || old.Tiers[0].Cost.Rate != "0.27" {
			t.Fatal("lost purchase history", old)
		}
	}
}

func checkFinance(t *testing.T, request func(string, string, string, any, int) *httptest.ResponseRecorder,
	model, channel string) {
	t.Helper()
	const path = "/api/v1/admin/credits/finance"
	request("GET", path, "owner", nil, 403)
	var report credits.FinanceReport
	decodeBillingResponse(t, request("GET", path+"?days=7", "outside", nil, 200), &report)
	var paid, pending, released int
	found := false
	for _, r := range report.Items {
		if r.ModelID != model {
			continue
		}
		paid += r.Settled
		pending += r.Pending
		released += r.Released
		if r.ChannelModelID != channel {
			continue
		}
		found = true
		if r.Settled != 1 || r.Revenue != "2000" || r.EstimatedCNY != "0.27" || r.ReceiptProfit != "" {
			t.Fatal("wrong final channel margin", r)
		}
	}
	if !found || paid != 1 || pending != 1 || released != 1 {
		t.Fatal("orders counted by attempts or lost", report)
	}
}

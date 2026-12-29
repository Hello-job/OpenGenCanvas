package httpapitest

import (
	"encoding/csv"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/storefront"
)

func testCrossOrderReports(t *testing.T,
	request func(string, string, string, any, int) *httptest.ResponseRecorder,
	first, second string, task generation.Task,
) {
	t.Helper()
	const base = "/api/v1/admin/api-call-logs"
	filters := url.Values{"request": {"media:" + task.ID}, "orderState": {"settled"}, "kind": {"submit"}}
	path := base + "/upstream?" + filters.Encode()
	request("GET", path, "owner", nil, 403)
	request("GET", base+"/upstream?kind=invalid", "outside", nil, 400)
	request("GET", base+"/reconciliation/export", "owner", nil, 403)
	var log storefront.CallRequestReportPage
	decodeBillingResponse(t, request("GET", path, "outside", nil, 200), &log)
	if log.Total != 2 || len(log.Rows) != 2 {
		t.Fatalf("expected two filtered requests: %+v", log)
	}
	for _, row := range log.Rows {
		if row.Kind != "submit" || row.Dispatch.BusinessID != "media:"+task.ID ||
			row.Dispatch.OrderID != task.Billing.ID || row.StatusCode == nil {
			t.Fatalf("missing request or dispatch link: %+v", row)
		}
	}
	filters.Del("request")
	var cross storefront.CallRequestReportPage
	decodeBillingResponse(t, request("GET", base+"/upstream?"+filters.Encode(), "outside", nil, 200), &cross)
	if cross.Total < log.Total {
		t.Fatal("widening the report removed matching requests")
	}
	upstream := reportCSV(t, request("GET", base+"/upstream/export?request="+url.QueryEscape("media:"+task.ID)+
		"&kind=submit&offset=20", "outside", nil, 200))
	if len(upstream) != 2 || upstream[0]["order_id"] != task.Billing.ID ||
		upstream[0]["http_method"] != "POST" || upstream[1]["http_status"] != "429" {
		t.Fatalf("request export ignored selection or retained pagination: %+v", upstream)
	}
	accounting := reportCSV(t, request("GET", base+"/reconciliation/export?request="+url.QueryEscape("media:"+task.ID)+
		"&kind=submit", "outside", nil, 200))
	if len(accounting) != 2 {
		t.Fatalf("expected two unique attempts in the reconciliation report: %+v", accounting)
	}
	final, previous := accounting[0], accounting[1]
	if final["channel_model_id"] != second || final["wallet_consumed_microcredits"] != "2000" ||
		final["order_consumed_microcredits"] != "2000" || final["order_id"] != task.Billing.ID {
		t.Fatalf("final debit attributed incorrectly: %+v", final)
	}
	if previous["channel_model_id"] != first || previous["wallet_consumed_microcredits"] != "" ||
		previous["order_consumed_microcredits"] != "" || previous["purchase_currency"] != "USD" ||
		previous["purchase_amount"] != "0.02" || previous["purchase_evidence_id"] == "" {
		t.Fatalf("prior supplier receipt or non-duplicated debit missing: %+v", previous)
	}
}

func reportCSV(t *testing.T, response *httptest.ResponseRecorder) []map[string]string {
	t.Helper()
	if strings.Contains(response.Body.String(), "refused-fixture") ||
		response.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatal("report contains a private provider setting or allows caching")
	}
	rows, err := csv.NewReader(response.Body).ReadAll()
	if err != nil || len(rows) == 0 {
		t.Fatalf("expected CSV headers: %v", err)
	}
	out := make([]map[string]string, 0, len(rows)-1)
	for _, row := range rows[1:] {
		fields := make(map[string]string, len(row))
		for i, key := range rows[0] {
			fields[key] = row[i]
		}
		out = append(out, fields)
	}
	return out
}

package httpapitest

import (
	"net/http/httptest"
	"net/url"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"strings"
	"testing"
	"time"
)

func testHoldReview(t *testing.T, db *database.DB,
	request func(string, string, string, any, int) *httptest.ResponseRecorder,
	uid func() string, scopeID, id string) {
	t.Helper()
	const path = "/api/v1/admin/credits/executions"
	var charge credits.ExecutionCharge
	if err := db.ORM.First(&charge, "id=?", id).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.ORM.Model(&charge).UpdateColumn("created_at", time.Now().Add(-25*time.Hour)).Error; err != nil {
		t.Fatal(err)
	}
	request("GET", path+"?heldMinutes=-1", "outside", nil, 400)
	request("GET", path+"?reviewer=unknown", "outside", nil, 400)
	input := credits.ReviewInput{Version: charge.Version, RequestID: uid(), Evidence: "supplier case REF-521"}
	note := path + "/" + id + "/review"
	request("POST", note, "owner", input, 403)
	request("POST", note, "outside", input, 200)
	request("POST", note, "outside", input, 200)
	input.Evidence = "changed"
	request("POST", note, "outside", input, 409)
	input.RequestID = uid()
	request("POST", note, "outside", input, 409)
	var page credits.ExecutionPage
	decodeBillingResponse(t, request("GET", path+"?heldMinutes=1440&reviewer=mine", "outside", nil, 200), &page)
	if page.OverdueCount == nil || *page.OverdueCount < 1 || len(page.Items) != 1 {
		t.Fatal("missing cross-account alert")
	}
	item := page.Items[0]
	if item.ID != id || item.HeldMinutes == nil || *item.HeldMinutes < 1440 || item.State != "uncertain" ||
		len(item.Reviews) != 1 || item.Reviews[0].Evidence != "supplier case REF-521" || item.Reviews[0].ActorID == "" {
		t.Fatal("incorrect evidence, owner or disposition")
	}
	publicPath := "/api/v1/scopes/" + url.PathEscape(scopeID) + "/credit-executions"
	public := request("GET", publicPath, "owner", nil, 200).Body.String()
	orders := request("GET", publicPath+"?view=orders", "owner", nil, 200).Body.String()
	if !strings.Contains(orders, "heldAmount") {
		t.Fatal("wallet missing current hold")
	}
	public += orders
	for _, secret := range []string{"REF-521", "heldMinutes", "overdueCount", "reviews"} {
		if strings.Contains(public, secret) {
			t.Fatal("private review exposed")
		}
	}
}

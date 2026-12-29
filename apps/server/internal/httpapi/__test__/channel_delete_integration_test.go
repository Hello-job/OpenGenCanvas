package httpapitest

import (
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func testDeleteChannel(t *testing.T, db *gorm.DB,
	request func(string, string, any, bool, int) *httptest.ResponseRecorder,
) {
	t.Helper()
	const base = "/api/v1/admin/connections"
	var row models.Connection
	input := map[string]any{"name": "Delete fixture", "provider": "apimart",
		"baseUrl": "https://api.apimart.ai/v1", "enabled": true, "apiKey": "delete-fixture-secret",
		"headers": []models.HeaderInput{{Name: "X-Fixture", Value: "delete-fixture-header"}}}
	decodeBillingResponse(t, request("POST", base, input, true, 200), &row)
	path := base + "/" + row.ID
	request("GET", path+"/delete-preview", nil, false, 403)
	readPreview := func() storefront.ConnectionDeletion {
		var preview storefront.ConnectionDeletion
		body := request("GET", path+"/delete-preview", nil, true, 200)
		if strings.Contains(body.Body.String(), "delete-fixture-secret") ||
			strings.Contains(body.Body.String(), "delete-fixture-header") {
			t.Fatal("deletion preview leaked a credential")
		}
		decodeBillingResponse(t, body, &preview)
		return preview
	}
	stale := readPreview()
	var binding models.Published
	decodeBillingResponse(t, request("POST", "/api/v1/admin/models", map[string]any{
		"templateId": "apimart:seedream-4.5", "connectionId": row.ID, "enabled": true,
	}, true, 200), &binding)
	request("DELETE", path, map[string]any{"preview": stale.Preview}, true, 409)
	preview := readPreview()
	if preview.ModelCount != 1 || slices.Contains(preview.AffectedModels, binding.Name) {
		t.Fatalf("unlisted endpoint reported as a customer-facing model: %+v", preview)
	}
	payload := map[string]any{"preview": preview.Preview}
	request("DELETE", path, payload, false, 403)
	history := models.RouteAttempt{BusinessID: "delete-fixture:" + row.ID, Attempt: 1,
		ChannelModelID: binding.ID, ConnectionID: row.ID, Status: "succeeded"}
	mustProvider(t, db.Create(&history).Error)
	request("DELETE", path, payload, true, 204)
	request("DELETE", path, payload, true, 404)
	request("GET", path+"/delete-preview", nil, true, 404)
	request("GET", path+"/export", nil, true, 404)
	input["version"] = row.Version
	request("PUT", path, input, true, 404)

	assertDeletedChannel(t, db, request, row, binding, history)
	delete(input, "version")
	var replacement models.Connection
	decodeBillingResponse(t, request("POST", base, input, true, 200), &replacement)
	if replacement.ID == row.ID {
		t.Fatal("creating a new channel restored a deleted identity")
	}
}

func assertDeletedChannel(t *testing.T, db *gorm.DB,
	request func(string, string, any, bool, int) *httptest.ResponseRecorder,
	row models.Connection, binding models.Published, history models.RouteAttempt,
) {
	t.Helper()
	channels := request("GET", "/api/v1/admin/connections", nil, true, 200).Body.String()
	if strings.Contains(channels, row.ID) {
		t.Fatal("deleted channel visible to administrators")
	}
	bindings := request("GET", "/api/v1/admin/models", nil, true, 200).Body.String()
	if strings.Contains(bindings, binding.ID) {
		t.Fatal("retired binding visible to administrators")
	}
	if data := request("GET", "/api/v1/models", nil, false, 200).Body.String(); strings.Contains(data, binding.ID) {
		t.Fatal("retired binding visible to normal users")
	}
	var saved models.Connection
	mustProvider(t, db.Unscoped().Take(&saved, "id=?", row.ID).Error)
	if !saved.DeletedAt.Valid || saved.Enabled || len(saved.EncryptedKey) != 0 || len(saved.EncryptedHeaders) != 0 {
		t.Fatal("deleted channel retained live settings")
	}
	var retired models.Published
	mustProvider(t, db.Take(&retired, "id=?", binding.ID).Error)
	if retired.ArchivedAt == nil || retired.Enabled || retired.Version != binding.Version+1 {
		t.Fatal("channel model was not retired")
	}
	var detail storefront.CallLogDetail
	detailPath := "/api/v1/admin/api-call-logs/detail?attempt=1&business=" + url.QueryEscape(history.BusinessID)
	decodeBillingResponse(t, request("GET", detailPath, nil, true, 200), &detail)
	if detail.ConnectionID != row.ID || detail.ConnectionName != row.Name {
		t.Fatal("deletion detached historical dispatch")
	}
}

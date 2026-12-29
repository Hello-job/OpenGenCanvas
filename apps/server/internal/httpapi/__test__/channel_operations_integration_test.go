package httpapitest

import (
	"bytes"
	"image"
	"image/png"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func testChannelOperations(t *testing.T, db *gorm.DB, store *storage.Store, listModel func(string),
	request func(string, string, any, bool, int) *httptest.ResponseRecorder,
) {
	t.Helper()
	var channel models.Connection
	request("GET", "/api/v1/admin/api-call-logs", nil, false, 403)
	decodeBillingResponse(t, request("POST", "/api/v1/admin/connections", map[string]any{
		"name": "=fixture", "provider": "apimart", "baseUrl": "https://api.apimart.ai/v1",
		"apiKey": "connection-key-only", "enabled": true,
	}, true, 200), &channel)
	testConnectionDisplayOrder(t, request, channel)

	makeModel := func(template string) models.Published {
		t.Helper()
		var row models.Published
		decodeBillingResponse(t, request("POST", "/api/v1/admin/models", map[string]any{
			"templateId": template, "connectionId": channel.ID, "enabled": true,
		}, true, 200), &row)
		listModel(row.ID)
		return row
	}
	a, b := makeModel("apimart:seedream-4.5"), makeModel("apimart:nano-banana-pro")
	tagsPath := "/api/v1/admin/models/" + a.ID + "/tags"
	tags := map[string]any{
		"version": a.Version, "tags": []string{"Creative", "海报"},
		"description": "参考图生成", "icon": "seed",
	}
	request("PUT", tagsPath, tags, false, 403)
	request("PUT", tagsPath, map[string]any{"version": a.Version, "tags": []string{"dup", "DUP"}}, true, 400)
	request("PUT", tagsPath, tags, true, 204)
	request("PUT", tagsPath, tags, true, 409)
	a.Version++
	orderPath := "/api/v1/admin/connections/" + channel.ID + "/model-order"
	request("PUT", orderPath, map[string]any{"items": []models.OrderItem{{ID: b.ID, Version: b.Version}}}, true, 409)
	request("PUT", orderPath, map[string]any{"items": []models.OrderItem{
		{ID: b.ID, Version: b.Version}, {ID: a.ID, Version: a.Version},
	}}, true, 204)
	a.Version++
	b.Version++
	testChannelCallViews(t, db, store, request, a, channel)
	archivePath := "/api/v1/admin/models/bulk-archive"
	aItem := storefront.BatchArchiveItem{OrderItem: models.OrderItem{ID: a.ID, Version: a.Version}}
	bItem := storefront.BatchArchiveItem{OrderItem: models.OrderItem{ID: b.ID, Version: b.Version - 1}}
	request("POST", archivePath, map[string]any{"items": []storefront.BatchArchiveItem{aItem, bItem}}, true, 409)
	var stored models.Published
	mustProvider(t, db.Take(&stored, "id = ?", a.ID).Error)
	if stored.ArchivedAt != nil || !stored.Enabled || len(stored.Tags) != 2 ||
		stored.DisplayDescription != "参考图生成" || stored.DisplayIcon != "seed" {
		t.Fatalf("failed atomic archive altered binding: %+v", stored)
	}
	bItem.Version++
	request("POST", archivePath, map[string]any{"items": []storefront.BatchArchiveItem{aItem, bItem}}, true, 204)
	mustProvider(t, db.Take(&stored, "id = ?", a.ID).Error)
	if stored.ArchivedAt == nil || stored.Enabled {
		t.Fatal("bulk archive did not persist")
	}
}

func testConnectionDisplayOrder(t *testing.T,
	request func(string, string, any, bool, int) *httptest.ResponseRecorder, chosen models.Connection,
) {
	t.Helper()
	const list = "/api/v1/admin/connections"
	const path = "/api/v1/admin/connection-order"
	var all struct{ Connections []models.Connection }
	decodeBillingResponse(t, request("GET", list, nil, true, 200), &all)
	if len(all.Connections) < 2 {
		t.Fatal("missing order fixture")
	}
	var expected, reordered []string
	reordered = append(reordered, chosen.ID)
	for _, conn := range all.Connections {
		expected = append(expected, conn.ID)
		if conn.ID != chosen.ID {
			reordered = append(reordered, conn.ID)
		}
	}
	order := models.ConnectionOrder{ExpectedIDs: expected, IDs: reordered}
	request("PUT", path, order, false, 403)
	request("PUT", path, order, true, 204)
	request("PUT", path, order, true, 409)
	decodeBillingResponse(t, request("GET", list, nil, true, 200), &all)
	if first := all.Connections[0]; first.ID != chosen.ID || first.Version != chosen.Version {
		t.Fatalf("display order changed configuration identity: %+v", first)
	}
}

func testChannelCallViews(t *testing.T, db *gorm.DB, store *storage.Store,
	request func(string, string, any, bool, int) *httptest.ResponseRecorder,
	model models.Published, channel models.Connection,
) {
	t.Helper()
	taskID, requestID := "cc720000-0000-4000-8000-000000000001", "cc720000-0000-4000-8000-000000000002"
	actor, scopeID := "models-test-user", "personal:models-test-user"
	mustProvider(t, scope.EnsurePersonal(db, actor))
	task := generation.Task{ID: taskID, UserID: actor, ScopeID: scopeID, RequestID: requestID,
		RequestHash: "call-log", Source: generation.ImageToolSource, Kind: "image",
		ModelID: model.ID, ConnectionID: channel.ID, ModelName: model.Name,
		TemplateRevision: "log-test", UpstreamModel: "test", Prompt: "private-prompt", ParametersJSON: "{}",
		InputAssetsJSON: "[]", EncryptedRuntime: []byte{1}, Status: "succeeded"}
	mustProvider(t, db.Create(&task).Error)
	asset := createChannelCallAsset(t, db, store, task)
	defer db.Delete(&task)
	defer db.Delete(&asset)
	business := "media:" + taskID
	now := time.Now().UTC().Add(-time.Hour)
	mustProvider(t, db.Exec(`INSERT INTO credit_execution_charges(id,business_id,scope_id,actor_id,model_id,model_name,
 template_revision,input_hash,kind,action,mode,pricing_status,state)
 VALUES (?,?,?,?,?,?, 'log-test','call-log','image','generation','legacy_exempt','legacy_exempt','legacy_exempt')`,
		requestID, business, scopeID, actor, model.ID, model.Name).Error)
	testChannelCallRows(t, db, business, model, channel, now)
	defer db.Where("channel_model_id=?", model.ID).Delete(&models.RouteAttempt{})
	const base = "/api/v1/admin/api-call-logs"
	var page storefront.CallLogPage
	decodeBillingResponse(t, request("GET", base+"?request=fixture-log", nil, true, 200), &page)
	if page.Total != 1 || len(page.Rows) != 1 || page.Rows[0].OrderID != requestID || page.Rows[0].ActorID != actor {
		t.Fatalf("wrong call page: %+v", page)
	}
	var detail storefront.CallLogDetail
	query := "?business=" + url.QueryEscape(business) + "&attempt=1"
	decodeBillingResponse(t, request("GET", base+"/detail"+query, nil, true, 200), &detail)
	if len(detail.Assets) != 1 || detail.Assets[0].ID != asset.ID {
		t.Fatalf("missing archived result: %+v", detail)
	}
	request("GET", base+"/asset/"+asset.ID+query, nil, false, 403)
	request("GET", base+"/asset/"+requestID+query, nil, true, 404)
	request("GET", base+"/asset/"+asset.ID+query, nil, true, 200)
	var accesses int64
	mustProvider(t, db.Table("admin_call_asset_access").Where("asset_id=? AND business_id=?", asset.ID, business).
		Count(&accesses).Error)
	if accesses != 1 {
		t.Fatalf("asset access audit count = %d", accesses)
	}
	var counts storefront.CallAnalytics
	decodeBillingResponse(t, request("GET", base+"/analytics?channel="+channel.ID, nil, true, 200), &counts)
	if counts.DAU != 1 || counts.MAU != 1 || counts.Requests != 10 || len(counts.Models) != 1 ||
		counts.P50DurationMS == nil || *counts.P50DurationMS != 1000 || counts.PhaseSamples != 1 ||
		counts.QueueP95MS == nil || *counts.QueueP95MS != 2000 || counts.ProviderP95MS == nil ||
		*counts.ProviderP95MS != 800 || counts.ArchiveP95MS == nil || *counts.ArchiveP95MS != 200 {
		t.Fatalf("wrong call counts: %+v", counts)
	}
	csv := request("GET", base+"/export?request=fixture-log", nil, true, 200).Body
	if !bytes.Contains(csv.Bytes(), []byte("'=fixture")) || bytes.Contains(csv.Bytes(), []byte("private-prompt")) {
		t.Fatalf("unsafe CSV cell or leaked payload: %s", csv.String())
	}
	testChannelHealthAndCatalog(t, request, model)
	testChannelAvailabilityPermission(t, db, request)
}

func testChannelCallRows(t *testing.T, db *gorm.DB, business string, row models.Published,
	channel models.Connection, at time.Time,
) {
	t.Helper()
	for i := 0; i < 10; i++ {
		id := business
		if i != 0 {
			id = "fixture-log:" + string(rune('a'+i))
		}
		a := models.RouteAttempt{BusinessID: id, Attempt: 1, ChannelModelID: row.ID, ConnectionID: channel.ID,
			Status: "succeeded", CreatedAt: at, UpdatedAt: at.Add(time.Second)}
		if i == 0 {
			a.UpstreamRequestID = "fixture-log"
		} else if i == 9 {
			a.Status, a.Reason = "failed", "upstream_invalid_input"
		}
		mustProvider(t, db.Create(&a).Error)
		if i == 0 {
			mustProvider(t, db.Model(&a).UpdateColumns(map[string]any{
				"queued_at": at.Add(-2 * time.Second), "output_ready_at": at.Add(800 * time.Millisecond),
				"archived_at": at.Add(time.Second),
			}).Error)
		}
	}
}

func createChannelCallAsset(t *testing.T, db *gorm.DB, store *storage.Store, task generation.Task) assets.Asset {
	t.Helper()
	id := "cc720000-0000-4000-8000-000000000003"
	var raw bytes.Buffer
	mustProvider(t, png.Encode(&raw, image.NewRGBA(image.Rect(0, 0, 2, 2))))
	info, err := store.Put(id, raw.Bytes())
	mustProvider(t, err)
	a := assets.Asset{ID: id, TaskID: task.ID, UserID: task.UserID, ScopeID: task.ScopeID,
		StorageBackend: "local", StorageKey: id, ContentType: info.MIME, ByteSize: info.Size,
		Width: info.Width, Height: info.Height}
	mustProvider(t, db.Create(&a).Error)
	return a
}

func testChannelHealthAndCatalog(t *testing.T, request func(string, string, any, bool, int) *httptest.ResponseRecorder,
	model models.Published,
) {
	t.Helper()
	var health []models.RouteHealth
	decodeBillingResponse(t, request("GET", "/api/v1/admin/route-health", nil, true, 200), &health)
	for _, row := range health {
		if row.ChannelModelID == model.ID &&
			(row.P95DurationMS24h != 1000 || row.Known24h != 10 || row.Succeeded24h != 9 ||
				row.LatestError != "upstream_invalid_input" || len(row.RecentOutcomes) != 10) {
			t.Fatalf("wrong channel health: %+v", row)
		}
	}
	var catalog struct{ Models []models.PublicModel }
	decodeBillingResponse(t, request("GET", "/api/v1/models", nil, false, 200), &catalog)
	for _, row := range catalog.Models {
		if row.ID == model.ID && row.Availability != nil && row.Availability.SuccessRate24h != nil &&
			*row.Availability.SuccessRate24h == .9 && len(row.Tags) == 2 {
			return
		}
	}
	t.Fatalf("authorized availability missing: %+v", catalog.Models)
}

func testChannelAvailabilityPermission(t *testing.T, db *gorm.DB,
	request func(string, string, any, bool, int) *httptest.ResponseRecorder,
) {
	t.Helper()
	mustProvider(t, db.Exec(`INSERT INTO sales_groups (id,name,version,all_channels,channels,multiplier_bps,
 models,points_per_cny,points_per_usd) VALUES ('ops-test-denied','Ops hidden',1,false,'[]',10000,'{}','','')`).Error)
	defer db.Exec("DELETE FROM sales_groups WHERE id='ops-test-denied'")
	mustProvider(t, db.Exec(`INSERT INTO sales_members (user_id,group_id,version)
 VALUES ('models-test-user','ops-test-denied',1)`).Error)
	defer db.Exec("DELETE FROM sales_members WHERE user_id='models-test-user'")
	var catalog struct{ Models []models.PublicModel }
	decodeBillingResponse(t, request("GET", "/api/v1/models", nil, false, 200), &catalog)
	if len(catalog.Models) != 0 {
		t.Fatalf("unavailable channels leaked into a restricted catalog: %+v", catalog.Models)
	}
}

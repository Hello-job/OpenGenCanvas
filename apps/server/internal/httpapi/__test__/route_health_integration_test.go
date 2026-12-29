package httpapitest

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"testing"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

func testRouteHealth(t *testing.T, db *gorm.DB,
	req func(string, string, string, any, int) *httptest.ResponseRecorder,
	target, connection, model string, params map[string]any) {
	t.Helper()
	ctx := context.Background()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	const path = "/api/v1/admin/route-health"
	req("GET", path, "owner", nil, 403)
	sample := map[string]any{"parameters": params, "scopeId": "test", "requestId": "same"}
	req("POST", target+"/simulate", "owner", sample, 403)
	req("POST", target+"/simulate", "platform", map[string]any{"version": 9999}, 409)
	simulate := func() []credits.SimulatedRoute {
		var page struct{ Routes []credits.SimulatedRoute }
		must(json.Unmarshal(req("POST", target+"/simulate", "platform", sample, 200).Body.Bytes(), &page))
		if len(page.Routes) != 2 {
			t.Fatal("missing routes")
		}
		return page.Routes
	}
	for _, r := range simulate() {
		if !r.Eligible || r.Preview == nil || r.Preview.Amount == nil || *r.Preview.Amount != "30000" ||
			r.Selected != (r.ChannelModelID == model) || r.Selected != (r.Rank == 1) {
			t.Fatalf("bad preview %+v", r)
		}
	}
	cfg, err := platform.Read(db)
	must(err)
	policy := cfg.Policy.Request
	must(platform.RecordRoute(ctx, db, connection, model, policy, 400, "", true))
	must(platform.CheckCurrentRoute(db, connection, model))
	must(platform.RecordRoute(ctx, db, connection, model, policy, 429, "120", true))
	if !errors.Is(platform.CheckCurrentRoute(db, connection, model), platform.ErrCircuit) {
		t.Fatal("model not held")
	}
	must(platform.CheckCurrentRoute(db, connection, "00000000-0000-0000-0000-000000000001"))
	for _, r := range simulate() {
		if r.ChannelModelID == model {
			if r.Eligible || r.Block == nil || r.Block.Reason != "rate_limited" ||
				time.Until(r.Block.Until) < time.Minute {
				t.Fatalf("bad hold %+v", r)
			}
		} else if !r.Selected {
			t.Fatal("healthy alternate not selected")
		}
	}
	now := time.Now().UTC()
	for i, status := range []string{"succeeded", "failed", "uncertain", "skipped", "rejected"} {
		at := now
		if status == "rejected" {
			at = now.Add(-8 * 24 * time.Hour)
		}
		must(db.Create(&models.RouteAttempt{BusinessID: "health:" + status, Attempt: i + 1, ConnectionID: connection,
			ChannelModelID: model, Status: status, CreatedAt: at, UpdatedAt: at.Add(time.Second)}).Error)
	}
	var stats []models.RouteHealth
	must(json.Unmarshal(req("GET", path, "platform", nil, 200).Body.Bytes(), &stats))
	seen := 0
	for _, r := range stats {
		if r.ConnectionID != connection {
			continue
		}
		seen++
		if r.Succeeded != 1 || r.Failed != 1 || r.Uncertain != 1 || r.AverageDurationMS != 1000 ||
			(r.Block != nil) != (r.ChannelModelID == model) {
			t.Fatalf("stats %+v", r)
		}
	}
	if seen != 2 {
		t.Fatal("missing channel or model statistics")
	}
	must(db.Where("business_id LIKE ?", "health:%").Delete(&models.RouteAttempt{}).Error)
	must(db.Table("model_circuits").Where("model_id=?", model).Update("open_until", now.Add(-time.Second)).Error)
	must(platform.CheckCurrentRoute(db, connection, model))
	must(platform.RecordRoute(ctx, db, connection, model, policy, 401, "", true))
	if !errors.Is(platform.CheckCurrentRoute(db, connection, ""), platform.ErrCircuit) {
		t.Fatal("auth failure did not hold channel")
	}
	must(db.Where("connection_id=?", connection).Delete(&platform.Circuit{}).Error)
}

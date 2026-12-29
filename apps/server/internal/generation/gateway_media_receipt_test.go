package generation

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

func TestAsyncGatewayMediaReceiptIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.Open(ctx, dsn)
	must(err)
	defer db.Close()
	must(database.Migrate(ctx, db))
	a := &auth.Service{DB: db.ORM}
	must(a.InitAdmin(ctx, "receipt@example.test", "fixture-password-0000"))
	var actor auth.User
	must(db.ORM.Take(&actor, "email=?", "receipt@example.test").Error)
	var get atomic.Int32
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.URL.Path != "/api/log/token" ||
			r.Header.Get("Authorization") != "Bearer fixture-token" {
			t.Errorf("unexpected supplier request %s %s", r.Method, r.URL.Path)
			w.WriteHeader(400)
			return
		}
		get.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"data":[
 {"request_id":"video-job","model_name":"fixture-video","quota":20,"type":2},
 {"request_id":"audio-job","model_name":"fixture-audio","quota":25,"type":2},
 {"request_id":"charged-failure","model_name":"fixture-video","quota":12,"type":2},
 {"request_id":"verified-zero","model_name":"fixture-video","quota":0,"type":2},
 {"request_id":"unknown-zero","model_name":"fixture-video","quota":0,"type":2},
 {"request_id":"already-released","model_name":"fixture-video","quota":9,"type":2},
 {"request_id":"wrong-model","model_name":"another-model","quota":40,"type":2},
 {"request_id":"duplicate","model_name":"fixture-video","quota":20,"type":2}
 ]}`))
	}))
	defer up.Close()
	gateway, err := newapi.New(up.URL, "fixture-token")
	must(err)
	ms, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(make([]byte, 32)))
	must(err)
	s := &Service{DB: db, Models: ms, Gateway: gateway}
	conn := models.Connection{ID: "79000000-0000-4000-a000-000000000001", Name: "gateway async fixture",
		Provider: "openai-compatible", Version: 1, BaseURL: gateway.ChatBaseURL(), EncryptedKey: []byte{},
		Enabled: true, NewAPIReceipts: true,
		RequestTimeoutSeconds: 30, ConcurrencyLimit: 1}
	must(db.ORM.Create(&conn).Error)
	cases := []struct {
		kind, request, receipt, state string
		optIn, hasBill                bool
		consumed                      int64
		taskStatus, upstreamState     string
	}{
		{"video", "video-poll-1", "video-job", "settled", false, true, 200000, "succeeded", "succeeded"},
		{"audio", "audio-job", "", "settled", true, true, 250000, "succeeded", "succeeded"},
		{"video", "wrong-model", "", "uncertain", true, false, 0, "succeeded", "succeeded"},
		{"video", "no-opt-in", "", "uncertain", false, false, 0, "succeeded", "succeeded"},
		{"video", "duplicate", "", "uncertain", true, false, 0, "succeeded", "succeeded"},
		{"video", "different-poll-id", "duplicate", "uncertain", false, false, 0, "succeeded", "succeeded"},
		{"video", "charged-failure", "", "uncertain", true, true, 0, "failed", "failed"},
		{"video", "verified-zero", "", "released", true, true, 0, "failed", "failed"},
		{"video", "unknown-zero", "", "uncertain", true, true, 0, "uncertain", "unknown"},
		{"video", "already-released", "", "released", true, true, 0, "failed", "failed"},
	}
	for index, sample := range cases {
		model, id := gatewayMediaTestID(index, "02"), gatewayMediaTestID(index, "03")
		binding := models.Published{ID: model, ConnectionID: conn.ID, TemplateID: "fixture:" + id,
			Name: "fixture media", Enabled: true, Version: 1, OverridesJSON: "{}"}
		must(db.ORM.Create(&binding).Error)
		revision := gatewayMediaTestID(index, "05")
		must(db.ORM.Exec("INSERT INTO model_price_books(model_id) VALUES (?)", model).Error)
		must(db.ORM.Exec(`INSERT INTO model_price_revisions(id,model_id,version,template_revision,rules,created_by)
 VALUES (?,?,1,'fixture','[]',?)`, revision, model, actor.ID).Error)
		manifest := &models.Manifest{GatewayReceiptUsesTaskID: sample.optIn,
			Poll: &models.ManifestPoll{Path: "/tasks/{id}"}}
		if sample.receipt != "" {
			manifest.GatewayReceiptIDPath = "data.request_id"
		}
		saved, err := ms.SealExecution(id, runtimeSnapshot{Provider: "manifest", BaseURL: gateway.ChatBaseURL(),
			APIKey: "fixture-token", NewAPIReceipts: true, Protocol: &models.MediaProtocol{Manifest: manifest}})
		must(err)
		must(db.ORM.Create(&Task{ID: id, UserID: actor.ID, ScopeID: scope.PersonalID(actor.ID),
			Kind: sample.kind, NodeID: id, AudioMode: gatewayMediaTestAudioMode(sample.kind),
			RequestID: id, RequestHash: id,
			ModelID: model, ConnectionID: conn.ID, ModelName: binding.Name, TemplateRevision: "fixture",
			UpstreamModel: "fixture-" + sample.kind, UpstreamTaskID: sample.request, GatewayRequestID: sample.receipt,
			ParametersJSON:  "{}",
			InputAssetsJSON: "[]", EncryptedRuntime: saved, NewAPIReceipts: true, Status: sample.taskStatus}).Error)
		must(db.ORM.Create(&models.RouteAttempt{BusinessID: "media:" + id, Attempt: 1,
			ChannelModelID: model, ConnectionID: conn.ID, Status: sample.taskStatus,
			UpstreamRequestID: sample.request}).Error)
		policy := credits.CostPolicy{MarkupPercent: "0", CNYPerCredit: "1", CNYPerUSD: "1"}
		snapshot, err := json.Marshal(credits.PriceSnapshot{
			Settlement: credits.GatewaySettlement, GatewayQuotaPerUnit: 100,
			GatewayPolicy: &credits.GlobalPolicy{Policy: policy},
		})
		must(err)
		charge := credits.ExecutionCharge{
			ID: gatewayMediaTestID(index, "04"), BusinessID: "media:" + id, ScopeID: scope.PersonalID(actor.ID),
			ActorID: actor.ID, ModelID: model, TemplateRevision: "fixture", Kind: sample.kind, Action: "generation",
			Mode: "shadow", PricingStatus: "metered", PriceRevisionID: &revision,
			PriceSnapshotJSON: string(snapshot), Usage: json.RawMessage("{}"),
			State: "uncertain", UpstreamState: sample.upstreamState, Reason: "supplier_bill_unavailable", Version: 1,
		}
		if sample.request == "already-released" {
			zero := int64(0)
			charge.State, charge.Consumed = "released", &zero
		}
		must(db.ORM.Create(&charge).Error)
	}
	// The conflicting local duplicate is refused without blocking other archive receipts.
	if err := s.RefreshGatewayImageReceipts(ctx); err == nil {
		t.Fatal("duplicate receipt must return a conflict")
	}
	if get.Load() != 1 {
		t.Fatalf("expected one read-only log request, got %d", get.Load())
	}
	for i, sample := range cases {
		var charge credits.ExecutionCharge
		must(db.ORM.Take(&charge, "id=?", gatewayMediaTestID(i, "04")).Error)
		if charge.UpstreamState != sample.upstreamState ||
			charge.State != sample.state || (charge.SupplierBillJSON != nil) != sample.hasBill {
			t.Fatalf("unexpected receipt for %s: %s %s %v", sample.request,
				charge.State, charge.UpstreamState, charge.SupplierBillJSON)
		}
		if sample.state == "uncertain" && charge.Consumed != nil ||
			sample.state != "uncertain" && (charge.Consumed == nil || *charge.Consumed != sample.consumed) {
			t.Fatalf("unexpected debit for %s: %v", sample.request, charge.Consumed)
		}
	}
}

func gatewayMediaTestID(index int, prefix string) string {
	return fmt.Sprintf("79%s0000-0000-4000-a000-%012d", prefix, index+100)
}

func gatewayMediaTestAudioMode(kind string) string {
	if kind == "audio" {
		return "music"
	}
	return ""
}

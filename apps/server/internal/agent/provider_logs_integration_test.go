package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

type lateLogCase struct {
	name, fields      string
	recorded, release bool
}

func TestRefreshProviderLogsIntegration(t *testing.T) {
	f := newOrchestrationFixture(t)
	s, ctx := f.s, f.ctx
	db := s.DB.ORM
	must := func(err error) { t.Helper(); requireOrchestration(t, err) }
	cases := []lateLogCase{
		{"zero", `"cost_usd":0,"cost_credits":0`, true, true},
		{"positive", `"cost_usd":0.02,"cost_credits":1`, true, false},
		{"unknown", `"cost_usd":0`, true, false},
		{"duplicate", `"cost_usd":0,"cost_credits":0`, false, false},
		{"wrong-id", `"cost_usd":0,"cost_credits":0`, false, false},
		{"input-billed", `"cost_usd":0,"cost_credits":0`, true, false},
	}
	var posted atomic.Int32
	var visible atomic.Bool
	transport := memoryTransport(func(r *http.Request) (*http.Response, error) {
		reply := func(body string) (*http.Response, error) {
			return &http.Response{StatusCode: 200, Header: make(http.Header),
				Body: io.NopCloser(strings.NewReader(body))}, nil
		}
		if r.URL.Host != "api.apimart.ai" {
			return nil, fmt.Errorf("unexpected host")
		}
		if r.Method == "POST" && r.URL.Path == "/v1/images/generations" {
			n := int(posted.Add(1)) - 1
			if n >= len(cases) {
				return nil, errors.New("unexpected resubmission")
			}
			return reply(fmt.Sprintf(`{"code":200,"data":[{"task_id":%q,"status":"submitted"}]}`, cases[n].name))
		}
		if id, ok := strings.CutPrefix(r.URL.Path, "/v1/tasks/"); ok {
			msg := "Your request did not pass content safety review."
			if id == "input-billed" {
				msg += " This task is billed for input only, with no output cost."
			}
			const failed = `{"code":200,"data":{"id":%q,"status":"failed","error":{"message":%q}}}`
			if id == "zero" {
				return reply(strings.Replace(fmt.Sprintf(failed, id, msg), `"status":"failed"`,
					`"status":"failed","cost":0,"credits_cost":0`, 1))
			}
			return reply(fmt.Sprintf(failed, id, msg))
		}
		if id, ok := strings.CutPrefix(r.URL.Path, "/v1/logs/requests/"); ok {
			rows := ""
			for _, tc := range cases {
				if !visible.Load() || tc.name != id {
					continue
				}
				key := id
				if id == "wrong-id" {
					key = "other"
				}
				rows = fmt.Sprintf(`{"id":%q,"type":"consume",%s}`, key, tc.fields)
				if id == "duplicate" {
					rows += "," + rows
				}
			}
			return reply(fmt.Sprintf(`{"request_id":%q,"data":[%s]}`, id, rows))
		}
		return nil, fmt.Errorf("unexpected mock request %s", r.URL.Path)
	})
	client := &apimart.Client{HTTP: &http.Client{Transport: transport}}
	model := prepareLateLogMedia(t, f, client)
	owner := scope.PersonalID(f.user)
	wallet := &credits.Service{DB: db, Models: s.Models}
	balance := func(available, held int64) int64 {
		t.Helper()
		view, err := wallet.Overview(ctx, f.user, owner, false)
		must(err)
		if len(view.Accounts) != 1 || view.Accounts[0].Available != available || view.Accounts[0].Reserved != held {
			t.Fatalf("wallet want %d available and %d held, got %+v", available, held, view.Accounts)
		}
		return view.Version
	}
	total := int64(len(cases)) * 1000
	_, err := wallet.Mutate(ctx, f.user, owner, credits.Mutation{
		RequestID: id(), Version: balance(0, 0), Amount: fmt.Sprint(total), Reason: "provider log fixture"}, true)
	must(err)
	ids := make([]string, len(cases))
	for i, tc := range cases {
		in := generation.ImageToolInput{ScopeID: owner, RequestID: id(), Count: 1, ModelID: model.ID,
			TemplateRevision: model.Revision, Prompt: tc.name,
			Parameters: map[string]any{"ratio": "16:9", "resolution": "2K"}}
		_, err := s.Media.CreateToolImages(credits.WithConfirmation(ctx, ""), f.user, in)
		var challenge *credits.ConfirmationRequired
		if !errors.As(err, &challenge) || challenge.Amount != 1000 {
			t.Fatalf("expected confirmation: %v", err)
		}
		batch, err := s.Media.CreateToolImages(credits.WithConfirmation(ctx, challenge.ID), f.user, in)
		must(err)
		ids[i] = "media:" + batch.Tasks[0].ID
		deadline := time.Now().Add(20 * time.Second)
		for {
			task, err := s.Media.Get(ctx, f.user, batch.Tasks[0].ID)
			must(err)
			if task.Status == "failed" {
				if task.Billing == nil || task.Billing.State != "uncertain" {
					t.Fatalf("%s missing hold: %+v", tc.name, task.Billing)
				}
				break
			}
			if time.Now().After(deadline) {
				t.Fatalf("%s task status %s / %s", tc.name, task.Status, task.ErrorCode)
			}
			time.Sleep(50 * time.Millisecond)
		}
	}
	before := balance(0, total)
	var old credits.ExecutionCharge
	must(db.Take(&old, "business_id=?", ids[1]).Error)
	must(db.Model(&models.RouteAttempt{}).Where("business_id=?", old.BusinessID).
		UpdateColumn("updated_at", gorm.Expr("now()-interval '8 days'")).Error)
	visible.Store(true)
	must(s.RefreshProviderLogs(ctx))
	must(db.Take(&old, "id=?", old.ID).Error)
	if old.SupplierBillJSON != nil {
		t.Fatal("automatic polling exceeded its receipt window")
	}
	reviewed, err := s.ReviewProviderLogs(ctx, []string{old.ID})
	must(err)
	if len(reviewed) != 1 || reviewed[0].Status != "matched" {
		t.Fatalf("explicit review of older receipt: %+v", reviewed)
	}
	verify := func() {
		t.Helper()
		for i, tc := range cases {
			var charge credits.ExecutionCharge
			must(db.First(&charge, "business_id=?", ids[i]).Error)
			if (charge.SupplierBillJSON != nil) != tc.recorded {
				t.Errorf("%s receipt recorded=%t", tc.name, charge.SupplierBillJSON != nil)
			}
			if tc.release {
				if charge.State != "released" || charge.Reason != "verified_no_charge" ||
					charge.Consumed == nil || *charge.Consumed != 0 {
					t.Errorf("%s state=%s reason=%s", tc.name, charge.State, charge.Reason)
				}
			} else if charge.State != "uncertain" || charge.Consumed != nil {
				t.Errorf("%s state=%s", tc.name, charge.State)
			}
		}
	}
	verify()
	after := balance(1000, total-1000)
	if after != before+1 {
		t.Fatal("expected exactly one wallet release")
	}
	// Re-deliver the exact log inside the normal accounting transaction, in addition
	// to rerunning the scanner (which skips orders already carrying a receipt).
	var released credits.ExecutionCharge
	must(db.First(&released, "business_id=?", ids[0]).Error)
	var bill metering.Receipt
	must(json.Unmarshal([]byte(*released.SupplierBillJSON), &bill))
	if bill.Source != "apimart_task_status" {
		t.Fatal("lost original receipt")
	}
	bill.Source, bill.RequestID = "apimart_request_log", "zero"
	must(db.Transaction(func(tx *gorm.DB) error {
		return credits.ApplyProviderLogTx(tx, ids[0], bill.RequestID, &bill, nil)
	}))
	must(s.RefreshProviderLogs(ctx))
	verify()
	if balance(1000, total-1000) != after || int(posted.Load()) != len(cases) {
		t.Fatal("replayed debit or generation")
	}
}

func prepareLateLogMedia(t *testing.T, f *orchestrationFixture, client *apimart.Client) models.PublicModel {
	t.Helper()
	ctx, s := f.ctx, f.s
	must := func(err error) { t.Helper(); requireOrchestration(t, err) }
	db := s.DB.ORM
	must(db.Model(&auth.User{}).Where("id=?", f.user).Update("role", "admin").Error)
	must(scope.EnsurePersonal(db, f.user))
	yes := true
	conn, err := s.Models.SaveConnection(ctx, "", models.ConnectionInput{Name: "Late logs " + id(),
		Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "fixture", Enabled: &yes})
	must(err)
	m, err := s.Models.SaveModel(ctx, "", models.ModelInput{ConnectionID: conn.ID,
		TemplateID: "apimart:seedream-4.5", Enabled: &yes})
	must(err)
	def, err := s.Models.ChannelDefinition(ctx, m.ID)
	must(err)
	model := def.PublicModel
	pricing := &credits.Service{DB: db, Models: s.Models}
	_, err = pricing.ChangeListings(ctx, f.user, credits.ListingBatch{Items: []credits.ListingChange{
		{
			ModelID:           m.ID,
			ChannelVersion:    def.ChannelVersion,
			ConnectionVersion: def.ConnectionVersion,
			TemplateRevision:  def.Revision,
			Strategy:          "manual",
			Rules: []credits.Rule{
				{Action: "generation", Unit: "request", Rate: "1000", When: map[string]any{}},
			},
		},
	}}, false)
	must(err)
	settings := &platform.Service{DB: db}
	prior, err := settings.Get(ctx)
	must(err)
	updated := prior
	updated.Policy.CreditBillingMode = "enforced"
	saved, err := settings.Update(ctx, f.user, updated)
	must(err)
	t.Cleanup(func() {
		prior.Version = saved.Version
		_, err := settings.Update(ctx, f.user, prior)
		if err != nil {
			t.Error(err)
		}
	})
	store, err := storage.NewLocal(t.TempDir())
	must(err)
	s.Media = generation.New(s.DB, s.Models, client, store)
	queue, err := jobs.New(s.DB, slog.New(slog.NewTextHandler(io.Discard, nil)), s.Media.Register)
	must(err)
	s.Media.Queue = queue
	must(queue.Start(ctx))
	t.Cleanup(func() { _ = queue.StopAndCancel(context.Background()) })
	return model
}

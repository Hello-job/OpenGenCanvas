package httpapitest

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/teams"
)

func TestCreditsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	must(database.Migrate(ctx, db))
	must(database.Migrate(ctx, db))
	accounts := auth.New(db.ORM, "http://127.0.0.1:3044", nil)
	hash, e := auth.HashPassword("Credits fixture password 123!")
	must(e)
	tokens := map[string]string{}
	actor := func(name string) string { return "credits-" + name }
	for _, name := range []string{"owner", "editor", "viewer", "platform"} {
		role := "user"
		if name == "platform" {
			role = "admin"
		}
		user := auth.User{ID: actor(name), Email: actor(name) + "@example.test", PasswordHash: hash, Role: role}
		must(db.ORM.Create(&user).Error)
		must(scope.EnsurePersonal(db.ORM, user.ID))
		_, raw, e := accounts.Login(ctx, user.Email, "Credits fixture password 123!")
		must(e)
		tokens[name] = raw
	}
	ts := &teams.Service{DB: db.ORM}
	team := "c4440000-0000-4000-8000-000000000001"
	sc := scope.TeamID(team)
	_, e = ts.Create(ctx, actor("owner"), team, "积分验收团队")
	must(e)
	join := func(name, role string) {
		d, e := ts.Get(ctx, actor("owner"), team)
		must(e)
		must(ts.Invite(ctx, actor("owner"), team, d.Team.Version, actor(name)+"@example.test", role))
		in, e := ts.Inbox(ctx, actor(name))
		must(e)
		must(ts.Respond(ctx, actor(name), in[0].ID, true))
	}
	join("editor", "editor")
	join("viewer", "viewer")
	ms, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{44}, 32)))
	must(e)
	yes := true
	connection, e := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Credit price fixture", Provider: "apimart", BaseURL: "https://api.apimart.ai/v1", APIKey: "credit-secret-fixture-value", Enabled: &yes})
	must(e)
	_, e = ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: "apimart:seedream-4.5", Enabled: &yes})
	must(e)
	defs, e := ms.GatewayDefinitions(ctx)
	must(e)
	model := defs[0].PublicModel
	params := map[string]any{}
	for _, f := range model.Fields {
		params[f.Key] = f.Default
	}
	cs := &credits.Service{DB: db.ORM, Models: ms}
	r := httpapi.New(
		func(ctx context.Context) error { return database.Ready(ctx, db) },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	creditsapi.Register(r, accounts, ms, nil, nil)
	platformapi.Register(r, accounts, &platform.Service{DB: db.ORM}, nil, ms)
	registerModelRoutes(r, accounts, ms)
	canvasapi.Register(r, accounts, canvas.New(db.ORM))
	id := func(n int) string { return fmt.Sprintf("c4440000-0000-4000-8001-%012d", n) }
	req := func(method, path, name string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		request := httptest.NewRequest(method, path, bytes.NewReader(raw))
		if name != "" {
			request.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[name]})
		}
		if body != nil {
			request.Header.Set("Origin", accounts.PublicURL)
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, request)
		if w.Code != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	overview := func(name string, asAdmin bool) credits.Overview {
		t.Helper()
		v, e := cs.Overview(ctx, actor(name), sc, asAdmin)
		must(e)
		return v
	}
	mutate := func(name string, n int, units, member string, adjust bool) credits.Operation {
		t.Helper()
		v := overview(name, adjust)
		op, e := cs.Mutate(ctx, actor(name), sc, credits.Mutation{RequestID: id(n), Version: v.Version, Amount: units, Reason: "验收调拨", MemberID: member}, adjust)
		must(e)
		return op
	}
	balance := func(member string) (int64, int64) {
		v := overview("platform", true)
		for _, a := range v.Accounts {
			if a.MemberID == member {
				return a.Available, a.Reserved
			}
		}
		return 0, 0
	}
	quoteIn := credits.QuoteInput{ScopeID: sc, ModelID: model.ID, TemplateRevision: model.Revision, Parameters: params, Prompt: "影子报价，不能生成"}
	var frozen credits.Quote
	t.Run("zero balances authorization and no implicit funding", func(t *testing.T) {
		req("GET", "/api/v1/scopes/"+sc+"/credits", "", nil, 401)
		req("GET", "/api/v1/scopes/"+sc+"/credits", "platform", nil, 404)
		v := overview("owner", false)
		if v.BillingMode != "shadow" {
			t.Fatal("billing enabled")
		}
		for _, a := range v.Accounts {
			if a.Available != 0 || a.Reserved != 0 {
				t.Fatal("implicit credit grant")
			}
		}
		viewer := overview("viewer", false)
		if viewer.CanManage || len(viewer.Accounts) != 1 || viewer.Accounts[0].MemberID != actor("viewer") {
			t.Fatal("viewer saw another account")
		}
		req("POST", "/api/v1/admin/credits/scopes/"+sc+"/adjustments", "owner", credits.Mutation{}, 403)
		req("POST", "/api/v1/scopes/"+sc+"/credit-transfers", "viewer", credits.Mutation{RequestID: id(1), Version: 1, Amount: "1", Reason: "x", MemberID: actor("editor")}, 403)
		req("POST", "/api/v1/credit-quotes", "viewer", quoteIn, 403)
		req("POST", "/api/v1/credit-quotes", "editor", quoteIn, 404)
	})
	req("GET", "/api/v1/admin/credits/executions?state=uncertain", "platform", nil, 200)
	req("GET", "/api/v1/admin/credits/executions", "owner", nil, 403)
	t.Run("adjustments idempotency and CAS", func(t *testing.T) {
		v := overview("platform", true)
		in := credits.Mutation{RequestID: id(2), Version: v.Version, Amount: "100000", Reason: "验收发放"}
		first, e := cs.Mutate(ctx, actor("platform"), sc, in, true)
		must(e)
		repeat, e := cs.Mutate(ctx, actor("platform"), sc, in, true)
		must(e)
		if first.ID != repeat.ID {
			t.Fatal("duplicate grant")
		}
		in.Amount = "100001"
		if _, e = cs.Mutate(ctx, actor("platform"), sc, in, true); !errors.Is(e, credits.ErrConflict) {
			t.Fatal(e)
		}
		in.RequestID = id(3)
		in.Amount = "1"
		if _, e = cs.Mutate(ctx, actor("platform"), sc, in, true); !errors.Is(e, credits.ErrConflict) {
			t.Fatal("stale version accepted", e)
		}
		if a, _ := balance(""); a != 100000 {
			t.Fatal(a)
		}
		mutate("owner", 4, "60000", actor("editor"), false)
		v = overview("owner", false)
		var wg sync.WaitGroup
		results := make(chan error, 2)
		for i := 5; i < 7; i++ {
			wg.Add(1)
			go func(n int) {
				defer wg.Done()
				_, e := cs.Mutate(ctx, actor("owner"), sc, credits.Mutation{RequestID: id(n), Version: v.Version, Amount: "30000", Reason: "并发分配", MemberID: actor("owner")}, false)
				results <- e
			}(i)
		}
		wg.Wait()
		close(results)
		ok, conflict := 0, 0
		for e := range results {
			if e == nil {
				ok++
			} else if errors.Is(e, credits.ErrConflict) {
				conflict++
			} else {
				t.Fatal(e)
			}
		}
		if ok != 1 || conflict != 1 {
			t.Fatal(ok, conflict)
		}
		v = overview("owner", false)
		_, e = cs.Mutate(ctx, actor("owner"), sc, credits.Mutation{RequestID: id(7), Version: v.Version, Amount: "10001", Reason: "不能超配", MemberID: actor("editor")}, false)
		if !errors.Is(e, credits.ErrFunds) {
			t.Fatal(e)
		}
	})
	t.Run("immutable model prices shadow quotes and exact integer amounts", func(t *testing.T) {
		input := credits.PriceInput{Version: 0, TemplateRevision: model.Revision, Rules: []credits.Rule{{When: map[string]any{}, Unit: "request", Rate: "0"}}}
		if _, e := cs.Publish(ctx, actor("platform"), model.ID, input); !errors.Is(e, credits.ErrInvalid) {
			t.Fatal("implicit free", e)
		}
		input.Rules[0].Rate = "2000"
		p, e := cs.Publish(ctx, actor("platform"), model.ID, input)
		must(e)
		if _, e = cs.Publish(ctx, actor("platform"), model.ID, input); !errors.Is(e, credits.ErrConflict) {
			t.Fatal("stale price overwrite", e)
		}
		listFixture(t, cs, actor("platform"), model.ID, 1)
		before := overview("platform", true)
		frozen, e = cs.Quote(ctx, actor("editor"), quoteIn)
		must(e)
		if frozen.Amount != 2000 || frozen.PriceRevisionID != p.ID || frozen.BillingMode != "shadow" {
			t.Fatal(frozen)
		}
		input.Version = 1
		input.Rules[0].Rate = "5000"
		_, e = cs.Publish(ctx, actor("platform"), model.ID, input)
		must(e)
		var old credits.Quote
		must(db.ORM.First(&old, "id=?", frozen.ID).Error)
		if old.Amount != 2000 || old.InputHash != frozen.InputHash {
			t.Fatal("quote repriced")
		}
		after := overview("platform", true)
		if before.Version != after.Version {
			t.Fatal("quote consumed credits")
		}
		for _, table := range []string{"image_tasks", "river_job", "credit_reservations"} {
			var n int64
			must(db.ORM.Table(table).Count(&n).Error)
			if n != 0 {
				t.Fatal("quote created task/reservation", table)
			}
		}
		response := req("GET", "/api/v1/admin/credits/prices", "platform", nil, 200)
		if strings.Contains(response.Body.String(), "credit-secret-fixture-value") {
			t.Fatal("secret leaked")
		}
		input.Version = 2
		input.Rules = append(input.Rules, input.Rules[0])
		if _, e = cs.Publish(ctx, actor("platform"), model.ID, input); !errors.Is(e, credits.ErrInvalid) {
			t.Fatal("ambiguous prices", e)
		}
	})
	t.Run("canvas image estimates and bound holds", func(t *testing.T) {
		testCanvasImageEstimates(t, cs, actor("platform"), sc, req)
	})
	t.Run("transaction rollback reserved uncertainty and member removal", func(t *testing.T) {
		before, _ := balance(actor("editor"))
		rolled := errors.New("enqueue rejected")
		e := db.ORM.Transaction(func(tx *gorm.DB) error {
			_, e := credits.ReserveTx(tx, actor("editor"), frozen.ID, frozen.InputHash, id(8), false)
			if e != nil {
				return e
			}
			return rolled
		})
		if !errors.Is(e, rolled) {
			t.Fatal(e)
		}
		if a, b := balance(actor("editor")); a != before || b != 0 {
			t.Fatal("reserve escaped rollback", a, b)
		}
		var reserved credits.Reservation
		must(db.ORM.Transaction(func(tx *gorm.DB) error {
			var e error
			reserved, e = credits.ReserveTx(tx, actor("editor"), frozen.ID, frozen.InputHash, id(8), false)
			return e
		}))
		must(db.ORM.Transaction(func(tx *gorm.DB) error {
			r, e := credits.ReserveTx(tx, actor("editor"), frozen.ID, frozen.InputHash, id(8), false)
			if r.ID != reserved.ID {
				t.Fatal("double reserve")
			}
			return e
		}))
		must(db.ORM.Transaction(func(tx *gorm.DB) error { return credits.MarkUncertainTx(tx, id(8)) }))
		if _, b := balance(actor("editor")); b != 2000 {
			t.Fatal("unknown result refunded")
		}
		d, e := ts.Get(ctx, actor("owner"), team)
		must(e)
		must(ts.ChangeMember(ctx, actor("owner"), team, actor("editor"), "", d.Team.Version, true))
		if a, b := balance(actor("editor")); a != 0 || b != 2000 {
			t.Fatal("inflight credit reclaimed", a, b)
		}
		must(db.ORM.Transaction(func(tx *gorm.DB) error { _, e := credits.ResolveTx(tx, id(8), 1000); return e }))
		pool, _ := balance("")
		must(db.ORM.Transaction(func(tx *gorm.DB) error { _, e := credits.ResolveTx(tx, id(8), 1000); return e }))
		if a, _ := balance(""); a != pool {
			t.Fatal("double settlement")
		}
		must(db.ORM.Transaction(func(tx *gorm.DB) error {
			_, e := credits.RefundTx(tx, id(8), actor("platform"), id(9), "确认补偿", 1000)
			return e
		}))
		must(db.ORM.Transaction(func(tx *gorm.DB) error {
			_, e := credits.RefundTx(tx, id(8), actor("platform"), id(9), "确认补偿", 1000)
			return e
		}))
		e = db.ORM.Transaction(func(tx *gorm.DB) error {
			_, e := credits.RefundTx(tx, id(8), actor("platform"), id(10), "重复补偿", 1)
			return e
		})
		if !errors.Is(e, credits.ErrInvalid) {
			t.Fatal("over refund", e)
		}
		req("GET", "/api/v1/scopes/"+sc+"/credits", "editor", nil, 404)
		join("editor", "editor")
	})
	t.Run("parallel reservations cannot overdraw the final member credits", func(t *testing.T) {
		quotes := make([]credits.Quote, 7)
		for i := range quotes {
			var e error
			quotes[i], e = cs.Quote(ctx, actor("owner"), quoteIn)
			must(e)
		}
		var wg sync.WaitGroup
		results := make(chan error, 7)
		for i, q := range quotes {
			wg.Add(1)
			go func(i int, q credits.Quote) {
				defer wg.Done()
				results <- db.ORM.Transaction(func(tx *gorm.DB) error {
					_, e := credits.ReserveTx(tx, actor("owner"), q.ID, q.InputHash, id(20+i), false)
					return e
				})
			}(i, q)
		}
		wg.Wait()
		close(results)
		successes, insufficient := 0, 0
		for e := range results {
			if e == nil {
				successes++
			} else if errors.Is(e, credits.ErrFunds) {
				insufficient++
			} else {
				t.Fatal(e)
			}
		}
		if successes != 6 || insufficient != 1 {
			t.Fatal(successes, insufficient)
		}
		if a, b := balance(actor("owner")); a != 0 || b != 30000 {
			t.Fatal(a, b)
		}
		var held []credits.Reservation
		must(db.ORM.Where("actor_id=? AND state='reserved'", actor("owner")).Find(&held).Error)
		for _, r := range held {
			must(db.ORM.Transaction(func(tx *gorm.DB) error { _, e := credits.ResolveTx(tx, r.BusinessID, 0); return e }))
		}
	})
	t.Run("ledger immutable integrity checks and atomic membership rollback", func(t *testing.T) {
		var entry credits.Entry
		must(db.ORM.First(&entry).Error)
		if e := db.ORM.Model(&entry).Update("available_delta", 123).Error; e == nil {
			t.Fatal("mutable ledger")
		}
		mutate("owner", 11, "1000", actor("editor"), false)
		must(db.ORM.Exec(`CREATE FUNCTION reject_credit_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected audit rejection'; END $$; CREATE TRIGGER reject_credit BEFORE INSERT ON credit_operations FOR EACH ROW EXECUTE FUNCTION reject_credit_audit()`).Error)
		d, e := ts.Get(ctx, actor("owner"), team)
		must(e)
		if e = ts.ChangeMember(ctx, actor("owner"), team, actor("editor"), "", d.Team.Version, true); e == nil {
			t.Fatal("removal survived audit failure")
		}
		must(db.ORM.Exec("DROP TRIGGER reject_credit ON credit_operations; DROP FUNCTION reject_credit_audit()").Error)
		if _, e = ts.Get(ctx, actor("editor"), team); e != nil {
			t.Fatal("membership not rolled back", e)
		}
		var pool credits.Account
		must(db.ORM.First(&pool, "scope_id=? AND member_id=''", sc).Error)
		originalAvailable := pool.Available
		must(db.ORM.Model(&pool).Update("available", originalAvailable+1).Error)
		if _, e = cs.Overview(ctx, actor("owner"), sc, false); !errors.Is(e, credits.ErrLedger) {
			t.Fatal("ledger corruption hidden", e)
		}
		must(db.ORM.Model(&pool).Update("available", originalAvailable).Error)
		// Sum all ledger projections after refunds and removals; total credits are conserved.
		all := overview("platform", true)
		var total int64
		for _, a := range all.Accounts {
			total += a.Available + a.Reserved
		}
		if total != 100000 {
			t.Fatal("credit conservation", total)
		}
	})
	t.Run("test recharge scope binding and concurrent payment", func(t *testing.T) {
		checkout, err := credits.NewTestCheckout(db.ORM)
		must(err)
		creditsapi.RegisterCheckout(r, accounts, checkout)
		personal := scope.PersonalID(actor("owner"))
		wallet := "/api/v1/scopes/" + personal + "/recharge-orders"
		teamWallet := "/api/v1/scopes/" + sc + "/recharge-orders"
		input := map[string]string{"requestId": id(9200)}
		req("POST", wallet, "", input, 401)
		req("POST", wallet, "editor", input, 404)
		req("POST", teamWallet, "editor", input, 403)
		pending := req("POST", wallet, "owner", input, 200)
		var order, replay credits.RechargeOrder
		must(json.Unmarshal(pending.Body.Bytes(), &order))
		must(json.Unmarshal(req("POST", wallet, "owner", input, 200).Body.Bytes(), &replay))
		if order.Status != "pending" || order.ID != replay.ID || order.OperationID != nil {
			t.Fatal("creation did not return one pending order")
		}
		req("POST", teamWallet, "owner", input, 409)
		req("POST", teamWallet+"/"+order.ID+"/confirm-test", "owner", map[string]any{}, 404)
		var before credits.Overview
		must(json.Unmarshal(req("GET", "/api/v1/scopes/"+personal+"/credits", "owner", nil, 200).Body.Bytes(), &before))
		results := make(chan string, 4)
		for range 4 {
			go func() {
				paid, err := checkout.Confirm(ctx, actor("owner"), personal, order.ID)
				if err != nil || paid.OperationID == nil {
					results <- ""
					return
				}
				results <- *paid.OperationID
			}()
		}
		var settled credits.RechargeOrder
		confirmed := req("POST", wallet+"/"+order.ID+"/confirm-test", "owner", map[string]any{}, 200)
		must(json.Unmarshal(confirmed.Body.Bytes(), &settled))
		for range 4 {
			if op := <-results; settled.OperationID == nil || op != *settled.OperationID {
				t.Fatal("payment replay created a different ledger operation")
			}
		}
		after, err := cs.Overview(ctx, actor("owner"), personal, false)
		must(err)
		if after.Accounts[0].Available-before.Accounts[0].Available != credits.TestRechargeMinor {
			t.Fatal("recharge credited wrong amount")
		}
		prior, _ := balance("")
		var teamOrder credits.RechargeOrder
		created := req("POST", teamWallet, "owner", map[string]string{"requestId": id(9201)}, 200)
		must(json.Unmarshal(created.Body.Bytes(), &teamOrder))
		req("POST", teamWallet+"/"+teamOrder.ID+"/confirm-test", "owner", map[string]any{}, 200)
		current, _ := balance("")
		if current-prior != credits.TestRechargeMinor {
			t.Fatal("team recharge must fund the shared account")
		}
	})
	t.Run("logical publication direct visibility and quote identity", func(t *testing.T) {
		const path = "/api/v1/admin/logical-models"

		channel, err := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Second",
			Provider: "apimart", BaseURL: "https://example.org/v1", APIKey: "fixture", Enabled: &yes})
		must(err)
		binding, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: channel.ID,
			TemplateID: "apimart:seedream-4.5", Enabled: &yes})
		must(err)
		if _, err = ms.ResolveExecution(ctx, binding.ID, model.Revision, params); !errors.Is(err,
			models.ErrNotFound) {
			t.Fatal("hidden direct selection", err)
		}
		price := credits.PriceInput{TemplateRevision: model.Revision,
			Rules: []credits.Rule{{When: map[string]any{}, Unit: "request", Rate: "7000"}}}
		_, err = cs.Publish(ctx, actor("platform"), binding.ID, price)
		must(err)
		input := storefront.LogicalInput{Name: "Automatic", PricePolicy: "unified", Routes: []storefront.LogicalRoute{
			{ChannelModelID: binding.ID, Priority: 200, Weight: 1, Enabled: true},
			{ChannelModelID: model.ID, Priority: 100, Weight: 1, Enabled: true},
		}}
		input.Presentation = models.Presentation{Icon: "seed", Description: "Public description", SortOrder: 12}
		field := model.Fields[0]
		input.Overrides = map[string]models.ParameterOverride{field.Key: {Default: field.Default}}
		req("POST", path, "owner", input, 403)
		var logical storefront.LogicalModel
		must(json.Unmarshal(req("POST", path, "platform", input, 200).Body.Bytes(), &logical))
		target := path + "/" + logical.ID
		input.Version = logical.Version
		input.Enabled = true
		req("PUT", target, "platform", input, 409)
		price.TemplateRevision = logical.Model.Revision
		price.Rules[0].Rate = "30000"
		_, err = cs.Publish(ctx, actor("platform"), logical.ID, price)
		must(err)
		req("PUT", target, "platform", input, 200)
		req("PUT", target, "platform", input, 409)
		testRouteHealth(t, db.ORM, req, target, channel.ID, binding.ID, params)
		publicRevision := func() string {
			var page struct{ Models []models.PublicModel }
			must(json.Unmarshal(req("GET", "/api/v1/models", "owner", nil, 200).Body.Bytes(), &page))
			revision := ""
			for _, item := range page.Models {
				if item.ID == binding.ID {
					t.Fatal("hidden channel exposed")
				}
				if item.ID == logical.ID && item.Selection == "logical" {
					if item.Icon != "seed" || item.Description != "Public description" ||
						!item.SupportsSelection(params, 0, 0) {
						t.Fatal("lost publication contract", item)
					}
					revision = item.Revision
				}
			}
			if revision == "" {
				t.Fatal("missing logical selection")
			}
			return revision
		}
		checkQuote := func(revision string, want int64) {
			quote, err := cs.Quote(ctx, actor("owner"),
				credits.QuoteInput{ScopeID: scope.PersonalID(actor("owner")), ModelID: logical.ID,
					TemplateRevision: revision, Parameters: params, Prompt: "sample"})
			must(err)
			if quote.Amount != want || quote.ChannelModelID == nil || *quote.ChannelModelID != binding.ID {
				t.Fatalf("wrong quote %+v", quote)
			}
		}
		first := publicRevision()
		checkQuote(first, 30000)
		t.Run("actor sales group filters catalog and prices logical orders", func(t *testing.T) {
			const path = "/api/v1/admin/credits/sales"
			req("GET", path, "owner", nil, 403)
			var group map[string]any
			body := map[string]any{"name": "企业", "allChannels": false, "channels": []string{channel.ID},
				"multiplierBps": 8000,
				"models":        map[string]any{logical.ID: map[string]any{"multiplierBps": 5000}}}
			must(json.Unmarshal(req("PUT", path, "platform", body, 200).Body.Bytes(), &group))
			assign := map[string]any{"userId": actor("owner"), "groupId": group["id"], "version": 0}
			req("PUT", path+"/member", "platform", assign, 200)
			req("PUT", path+"/member", "platform", assign, 409)
			checkQuote(publicRevision(), 12000)
			platformPath := path + "/platform"
			policy := map[string]any{"version": 1, "multiplierBps": 9000, "models": map[string]int64{logical.ID: 5000}}
			req("PUT", platformPath, "owner", policy, 403)
			req("PUT", platformPath, "platform", policy, 200)
			req("PUT", platformPath, "platform", policy, 409)
			checkQuote(publicRevision(), 6000)
			var priced struct{ Models []models.PublicModel }
			must(json.Unmarshal(req("GET", "/api/v1/models", "owner", nil, 200).Body.Bytes(), &priced))
			found := false
			for _, item := range priced.Models {
				if item.ID == logical.ID && len(item.PriceTiers) == 1 && item.PriceTiers[0].Amount == "6000" {
					found = true
				}
			}
			if !found {
				t.Fatal("effective retail tier missing", priced)
			}
			req("PUT", platformPath, "platform", map[string]any{
				"version": 2, "multiplierBps": 10000, "models": map[string]int64{}}, 200)
			rev := publicRevision()
			ex, err := ms.ResolveMediaIntent(ctx, logical.ID, rev,
				models.RouteIntent{Parameters: params, Action: "generation"}, false)
			must(err)
			order := credits.ExecutionInput{BusinessID: "sales-fixture", ActorID: actor("owner"),
				ScopeID: scope.PersonalID(actor("owner")),
				ModelID: logical.ID, TemplateRevision: rev, Route: ex.Route, Kind: "image",
				Parameters: params, InputHash: "sales"}
			must(db.ORM.Transaction(func(tx *gorm.DB) error {
				c, e := credits.BeginExecutionTx(tx, order)
				if e != nil {
					return e
				}
				if c.Amount == nil || *c.Amount != 12000 {
					t.Fatal("wrong group amount")
				}
				return nil
			}))
			page := req("GET", "/api/v1/models", "owner", nil, 200)
			if bytes.Contains(page.Body.Bytes(), []byte(model.ID)) {
				t.Fatal("excluded direct channel visible")
			}
			group["channels"] = []string{}
			req("PUT", path, "platform", group, 200)
			req("PUT", path, "platform", group, 409)
			page = req("GET", "/api/v1/models", "owner", nil, 200)
			if bytes.Contains(page.Body.Bytes(), []byte(logical.ID)) {
				t.Fatal("inaccessible logical model visible")
			}
			_, err = cs.Quote(ctx, actor("owner"),
				credits.QuoteInput{ScopeID: scope.PersonalID(actor("owner")), ModelID: logical.ID,
					TemplateRevision: first, Parameters: params, Prompt: "sample"})
			if err == nil {
				t.Fatal("excluded quote accepted")
			}
			must(db.ORM.Transaction(func(tx *gorm.DB) error {
				order.BusinessID = "excluded"
				if _, e := credits.BeginExecutionTx(tx, order); !errors.Is(e, credits.ErrForbidden) {
					t.Fatal("excluded admission", e)
				}
				return credits.AdvanceExecutionTx(tx, "sales-fixture", "settled", "test", nil)
			}))
			var paid credits.ExecutionCharge
			must(db.ORM.Where("business_id=?", "sales-fixture").Take(&paid).Error)
			if paid.Consumed == nil || *paid.Consumed != 12000 {
				t.Fatal("frozen sale changed")
			}
			note := credits.ReviewInput{Version: paid.Version, RequestID: id(982), Evidence: "supplier bill checked"}
			req("POST", "/api/v1/admin/credits/executions/"+paid.ID+"/review", "platform", note, 200)
			var report credits.FinanceReport
			query := "/api/v1/admin/credits/finance?basis=settled&model=" + logical.ID + "&channel=" + binding.ID
			must(json.Unmarshal(req("GET", query, "platform", nil, 200).Body.Bytes(), &report))
			if len(report.Trend) != 1 || report.Total.Shadow != 1 || len(report.Items) != 1 {
				t.Fatal("settlement attribution", report)
			}
			auditPath := "/api/v1/admin/credits/order-audit?order=" + paid.ID
			statementPath := "/api/v1/admin/credits/supplier-statement"
			req("GET", auditPath, "owner", nil, 403)
			req("GET", path+"/history", "owner", nil, 403)
			req("GET", path+"/history", "platform", nil, 200)
			batch := credits.StatementInput{CSV: "order,attempt,channelId,requestId,currency,amount,evidence\r\n" +
				paid.BusinessID + ",1," + binding.ID + ",,USD,0.03,statement-1"}
			req("POST", statementPath, "owner", batch, 403)
			preview := func(in credits.StatementInput) string {
				var v credits.StatementResult
				must(json.Unmarshal(req("POST", statementPath, "platform", in, 200).Body.Bytes(), &v))
				if len(v.Matches) != 1 || v.Preview == "" {
					t.Fatal(v)
				}
				return v.Preview
			}
			bad := credits.StatementInput{CSV: batch.CSV + "\nmissing,1,,,USD,0.03,no-match"}
			var problem struct{ StatementRow int }
			must(json.Unmarshal(req("POST", statementPath, "platform", bad, 409).Body.Bytes(), &problem))
			if problem.StatementRow != 2 {
				t.Fatal("missing conflicting statement row")
			}
			batch.Preview = preview(batch)
			next := credits.StatementInput{CSV: strings.Replace(batch.CSV, "0.03,statement-1", "0.04,statement-2", 1)}
			next.Preview = preview(next)
			preview(batch)
			preview(batch)
			req("POST", statementPath, "platform", next, 409)
			next.Preview = ""
			next.Preview = preview(next)
			preview(next)
			req("POST", statementPath, "platform", credits.StatementInput{
				CSV: strings.Replace(batch.CSV, "0.03", "1", 1)}, 409)
			var audit credits.OrderAudit
			must(json.Unmarshal(req("GET", auditPath, "platform", nil, 200).Body.Bytes(), &audit))
			if len(audit.Evidence) != 2 || audit.Evidence[0].Amount != "0.04" || len(audit.Steps) != 1 ||
				audit.Order.Consumed == nil || *audit.Order.Consumed != "12000" {
				t.Fatal(audit)
			}
			testCommerceParity(t, db.ORM, req, paid, binding.ID)

			if len(report.Users) != 1 || report.Users[0].Key != actor("owner") {
				t.Fatal(report.Users)
			}
			assign["version"] = 1
			assign["groupId"] = "default"
			req("PUT", path+"/member", "platform", assign, 200)
			group["version"] = 2
			group["remove"] = true
			req("PUT", path, "platform", group, 200)
			checkQuote(publicRevision(), 30000)
			req("GET", "/api/v1/admin/credits/finance?basis=settled&from=2026-01-01&to=2026-01-02&actor=none",
				"platform", nil, 200)
			req("GET", "/api/v1/admin/credits/finance?from=2026-01-01&to=2026-12-01", "platform", nil, 400)
		})
		input.Version++
		input.PricePolicy = "channel"
		req("PUT", target, "platform", input, 200)
		if _, err = ms.ResolveExecution(ctx, logical.ID, first, params); !errors.Is(err, models.ErrConflict) {
			t.Fatal("stale selection", err)
		}
		checkQuote(publicRevision(), 7000)
		overrides := fixtureSalesRates(1, "", "")
		overrides["models"] = map[string]any{
			binding.ID: map[string]any{"multiplierBps": 8000},
			logical.ID: map[string]any{"multiplierBps": 5000},
		}
		req("PUT", "/api/v1/admin/credits/sales", "platform", overrides, 200)
		checkQuote(publicRevision(), 5600)
		req("PUT", "/api/v1/admin/credits/sales", "platform", fixtureSalesRates(2, "3000000", "20000000"), 200)
		mixed := credits.PriceInput{Version: 1, TemplateRevision: model.Revision, Rules: []credits.Rule{{
			Unit: "request", Rate: "7000", Items: []credits.ChargeItem{
				{Name: "fixed", Meter: "request", SaleRate: "2000000", FixedCredits: true},
				{Name: "CNY", Meter: "request",
					SaleMoney: &credits.ItemMoney{Currency: "CNY", Rate: "2", CNYPerCredit: "1"}},
				{Name: "USD", Meter: "request", SaleMoney: &credits.ItemMoney{
					Currency: "USD", Rate: "0.5", CNYPerCredit: "1", CNYPerUSD: "7"}},
			},
		}}}
		req("PUT", "/api/v1/admin/credits/prices/"+binding.ID, "platform", mixed, 200)
		checkQuote(publicRevision(), 18007000)
		var mixedPage struct{ Models []models.PublicModel }
		must(json.Unmarshal(req("GET", "/api/v1/models", "owner", nil, 200).Body.Bytes(), &mixedPage))
		matched := false
		for _, item := range mixedPage.Models {
			if item.ID != logical.ID {
				continue
			}
			for _, tier := range item.PriceTiers {
				if len(tier.Items) == 3 && tier.Items[0].Amount == "2000000" && tier.Items[1].Amount == "6000000" &&
					tier.Items[2].Amount == "10000000" {
					matched = true
				}
			}
		}
		if !matched {
			t.Fatal("missing grouped add-ons")
		}
		rev := publicRevision()
		selected, err := ms.ResolveMediaIntent(ctx, logical.ID, rev, models.RouteIntent{
			Parameters: params, Action: "generation"}, false)
		must(err)
		must(db.ORM.Transaction(func(tx *gorm.DB) error {
			order, e := credits.BeginExecutionTx(tx, credits.ExecutionInput{BusinessID: "mixed-fixture",
				ActorID: actor("owner"), ScopeID: scope.PersonalID(actor("owner")), ModelID: logical.ID,
				TemplateRevision: rev, Route: selected.Route, Kind: "image", Parameters: params, InputHash: "mixed"})
			if e != nil {
				return e
			}
			if order.Amount == nil || *order.Amount != 18007000 {
				t.Fatal("mixed admission differs from quote")
			}
			return nil
		}))
		req("PUT", "/api/v1/admin/credits/sales", "platform", fixtureSalesRates(3, "", ""), 200)
		must(db.ORM.Transaction(func(tx *gorm.DB) error {
			return credits.AdvanceExecutionTx(tx, "mixed-fixture", "settled", "test", nil)
		}))
		var completed credits.ExecutionCharge
		must(db.ORM.Where("business_id=?", "mixed-fixture").Take(&completed).Error)
		if completed.Consumed == nil || *completed.Consumed != 18007000 {
			t.Fatal("mixed settlement repriced after group edit")
		}
		fallback, err := cs.Quote(ctx, actor("owner"), credits.QuoteInput{ScopeID: scope.PersonalID(actor("owner")),
			ModelID: logical.ID, TemplateRevision: publicRevision(), Parameters: params, Prompt: "sample"})
		must(err)
		if fallback.ChannelModelID == nil || *fallback.ChannelModelID != model.ID {
			t.Fatal("missing item rates must reroute to the priced backup")
		}
		dependencies, err := ms.Models(ctx)
		must(err)
		var impacted []string
		for _, d := range dependencies {
			if d.ID == binding.ID {
				impacted = d.AffectedModels
			}
		}
		if len(impacted) != 1 || impacted[0] != input.Name {
			t.Fatal("missing publication impact", impacted)
		}
		must(ms.ArchiveModel(ctx, binding.ID, binding.Version))
		stop := map[string]int64{"version": input.Version + 1}
		req("POST", target+"/pause", "owner", stop, 403)
		var paused storefront.LogicalModel
		must(json.Unmarshal(req("POST", target+"/pause", "platform", stop, 200).Body.Bytes(), &paused))
		if paused.Enabled || paused.Model.CanGenerate || paused.Presentation != input.Presentation ||
			len(paused.Overrides) != 1 || len(paused.Routes) != 2 {
			t.Fatal("lost paused revision", paused)
		}
		req("POST", target+"/pause", "platform", stop, 409)
		req("DELETE", target, "platform", map[string]int64{"version": paused.Version}, 204)
	})
	t.Run("enforced direct catalog distinguishes memory from inference", func(t *testing.T) {
		tx := db.ORM.Begin()
		if tx.Error != nil {
			t.Fatal(tx.Error)
		}
		defer tx.Rollback()
		svc := ms.WithDB(tx)
		prices := credits.Service{DB: tx, Models: svc}
		policies := platform.Service{DB: tx}
		setting, err := policies.Get(ctx)
		if err != nil {
			t.Fatal(err)
		}
		setting.Policy.CreditBillingMode = platform.CreditBillingEnforced
		if _, err = policies.Update(ctx, actor("platform"), setting); err != nil {
			t.Fatal(err)
		}
		conn, err := svc.SaveConnection(ctx, "", models.ConnectionInput{Name: "Memory", Provider: "openai-compatible",
			BaseURL: "https://example.org/v1", APIKey: "fixture", Enabled: &yes})
		if err != nil {
			t.Fatal(err)
		}
		window, limit, upstream := 128000, 8192, "memory-model"
		config := models.ChatConfig{CompatibilityProfile: "deepseek-chat-v1", MaxTokensField: "max_tokens",
			IncludeUsage: true, ContextWindow: &window, MaxOutputTokens: &limit, CapabilitySource: "fixture",
			ReasoningEffort: "provider-default", AllowedReasoningEfforts: []string{}}
		chat, err := svc.SaveModel(ctx, "", models.ModelInput{Name: "Memory", ConnectionID: conn.ID,
			TemplateID:    models.ChatTemplateID,
			UpstreamModel: &upstream, Enabled: &yes, ChatConfig: &config})
		if err != nil {
			t.Fatal(err)
		}
		_, err = prices.Publish(ctx, actor("platform"), chat.ID, credits.PriceInput{
			TemplateRevision: chat.ChatCapabilityRevision(),
			Rules: []credits.Rule{{When: map[string]any{}, Action: "memory_extraction",
				Unit: "request", Rate: "1000"}}})
		if err != nil {
			t.Fatal(err)
		}
		listFixture(t, &prices, actor("platform"), chat.ID, 1)
		inference, err := svc.PublicAgentChat(ctx)
		if err != nil || len(inference) != 0 {
			t.Fatal(inference, err)
		}
		memory, err := svc.MemoryExtractionModels(ctx)
		if err != nil || len(memory) != 1 || memory[0].ID != chat.ID {
			t.Fatal(memory, err)
		}
	})
	if marker := os.Getenv("CREDIT_UI_DONE"); marker != "" {
		listener, e := net.Listen("tcp", "127.0.0.1:18244")
		must(e)
		server := &http.Server{Handler: r, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("Credit UI ready: 127.0.0.1:18244")
		until := time.Now().Add(25 * time.Minute)
		for time.Now().Before(until) {
			if _, e := os.Stat(marker); e == nil {
				return
			}
			time.Sleep(time.Second)
		}
		t.Fatal("credit UI timeout")
	}
}

func fixtureSalesRates(version int64, cny, usd string) map[string]any {
	return map[string]any{"id": "default", "name": "默认", "version": version, "allChannels": true,
		"channels": []string{}, "multiplierBps": 10000, "models": map[string]any{},
		"pointsPerUsd": usd, "pointsPerCny": cny}
}

func testCommerceParity(t *testing.T, db *gorm.DB,
	req func(string, string, string, any, int) *httptest.ResponseRecorder,
	paid credits.ExecutionCharge, soldChannel string,
) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	priorChannel := "35000000-0000-4000-a000-0000000000a1"
	paid.ID = "35000000-0000-4000-a000-000000000905"
	paid.BusinessID, paid.ModelID = "filtered-cost-fixture", "filtered-cost-model"
	paid.RouteAttempt, paid.QuoteID = 1, nil
	must(db.Create(&paid).Error)
	must(db.Create(&models.RouteAttempt{BusinessID: paid.BusinessID, Attempt: 1,
		ChannelModelID: priorChannel, ConnectionID: priorChannel, Status: "failed"}).Error)
	must(db.Create(&models.RouteAttempt{BusinessID: paid.BusinessID, Attempt: 2,
		ChannelModelID: soldChannel, ConnectionID: priorChannel, Status: "succeeded"}).Error)
	must(db.Create(&credits.CostEvidence{ChargeID: paid.ID, Attempt: 2, ChannelID: soldChannel,
		Currency: "USD", Amount: "0.10", Evidence: "last-bill", Confirmed: true}).Error)
	must(db.Create(&credits.CostEvidence{ChargeID: paid.ID, Attempt: 1, ChannelID: priorChannel,
		Currency: "USD", Amount: "0.02", Evidence: "first-bill", Confirmed: true}).Error)
	must(db.Create(&credits.CostEvidence{ChargeID: paid.ID, Attempt: 1, ChannelID: priorChannel,
		Currency: "USD", Amount: "0.03", Evidence: "first-conflict"}).Error)

	issuesPath := "/api/v1/admin/credits/purchase-issues?state=disputed&channel=" + priorChannel
	req("GET", issuesPath, "owner", nil, 403)
	var issues credits.PurchaseIssuesPage
	must(json.Unmarshal(req("GET", issuesPath, "platform", nil, 200).Body.Bytes(), &issues))
	if len(issues.Items) != 1 || issues.Items[0].OrderID != paid.ID || issues.Items[0].Attempt != 1 {
		t.Fatalf("prior cost dispute: %+v", issues)
	}
	for _, sample := range []struct {
		channel, amount string
		sales           int
	}{{priorChannel, "0.02", 0}, {soldChannel, "0.10", 1}} {
		query := "/api/v1/admin/credits/finance?basis=settled&model=" + paid.ModelID + "&channel=" + sample.channel
		var report credits.FinanceReport
		must(json.Unmarshal(req("GET", query, "platform", nil, 200).Body.Bytes(), &report))
		want, _ := new(big.Rat).SetString(sample.amount)
		if len(report.Purchases) != 1 || report.Purchases[0].ChannelID != sample.channel ||
			report.Total.Shadow != sample.sales {
			t.Fatalf("channel %s: %+v", sample.channel, report)
		}
		if got, ok := new(big.Rat).SetString(report.Purchases[0].Amount); !ok || got.Cmp(want) != 0 {
			t.Fatalf("channel %s cost: %v", sample.channel, report.Purchases)
		}
	}

	queued := paid
	queued.ID, queued.BusinessID = "35000000-0000-4000-a000-000000000906", "batch-review-valid"
	queued.State, queued.UpstreamState, queued.Consumed = "uncertain", "unknown", nil
	must(db.Create(&queued).Error)
	const path = "/api/v1/admin/credits/executions/reconcile-batch"
	input := credits.BatchReconcileInput{Preview: true, Items: []credits.BatchReconcileItem{
		{ID: queued.ID, ReconcileInput: credits.ReconcileInput{
			RequestID: "35000000-0000-4000-a000-000000000983", Version: queued.Version,
			Reason: "verified provider no debit", Outcome: "released"}},
		{ID: paid.ID, ReconcileInput: credits.ReconcileInput{
			RequestID: "35000000-0000-4000-a000-000000000984", Version: paid.Version,
			Reason: "verified provider no debit", Outcome: "released"}},
	}}
	req("POST", path, "owner", input, 403)
	verify := func(w *httptest.ResponseRecorder) {
		t.Helper()
		var out struct {
			Items []credits.BatchReconcileResult
		}
		must(json.Unmarshal(w.Body.Bytes(), &out))
		if len(out.Items) != 2 || out.Items[0].Error != "" || out.Items[0].Consumed == nil ||
			*out.Items[0].Consumed != "0" || out.Items[1].Error != "conflict" {
			t.Fatalf("batch review result: %+v", out)
		}
	}
	verify(req("POST", path, "platform", input, 200))
	var current credits.ExecutionCharge
	must(db.Take(&current, "id=?", queued.ID).Error)
	if current.Version != queued.Version || current.State != "uncertain" {
		t.Fatal("preview changed charge")
	}
	input.Preview = false
	verify(req("POST", path, "platform", input, 200))
	verify(req("POST", path, "platform", input, 200))
	must(db.Take(&current, "id=?", queued.ID).Error)
	if current.Version != queued.Version+1 || current.State != "released" {
		t.Fatal("batch replay was not idempotent")
	}
}

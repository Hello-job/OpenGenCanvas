package agent

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
	"opengencanvas.local/server/internal/teams"
)

type memoryTransport func(*http.Request) (*http.Response, error)

func (f memoryTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestAgentMemoryIntegration(t *testing.T)                               { agentMemoryScenario(t, false) }
func TestAgentMemoryBillingIntegration(t *testing.T)                        { agentMemoryScenario(t, true) }
func agentMemoryScenario(t *testing.T, billing bool) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if !strings.Contains(dsn, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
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
	key := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{4}, 32))
	ms, e := storefront.New(db.ORM, key)
	must(e)
	enabled := true
	connection, e := ms.SaveConnection(ctx, "", models.ConnectionInput{Name: "Memory fixture", Provider: "openai-compatible", BaseURL: "https://fixture.example.com/v1", APIKey: "never-leak-memory-key", Enabled: &enabled})
	must(e)
	window, output := 128000, 8192
	upstream := "memory-fixture"
	config := models.ChatConfig{CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens", ContextWindow: &window, MaxOutputTokens: &output, CapabilitySource: "fixture", AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, e := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID, TemplateID: models.ChatTemplateID, Name: "Memory extractor", Enabled: &enabled, UpstreamModel: &upstream, ChatConfig: &config})
	must(e)
	const publisher = "memory-publisher"
	must(db.ORM.Create(&auth.User{
		ID: publisher, Email: publisher + "@example.test", Role: "admin", PasswordHash: "fixture",
	}).Error)
	def, e := ms.ChannelDefinition(ctx, model.ID)
	must(e)
	pricing := &credits.Service{DB: db.ORM, Models: ms}
	_, e = pricing.ChangeListings(ctx, publisher, credits.ListingBatch{Items: []credits.ListingChange{{
		ModelID: model.ID, TemplateRevision: def.Revision, ChannelVersion: def.ChannelVersion,
		ConnectionVersion: def.ConnectionVersion, Strategy: "manual", Rules: []credits.Rule{
			{Action: "memory_extraction", Unit: "request", Rate: "2000", When: map[string]any{}},
			{Action: "inference", Unit: "request", Rate: "2000", When: map[string]any{}},
		},
	}}}, false)
	must(e)
	runtime, _ := filepath.Abs("../../../agent-runtime/dist/index.js")
	s, e := New(db, ms, "node", runtime, "")
	must(e)
	s.MemoryDatabaseURL = dsn
	var calls atomic.Int64
	fail := false
	s.Client = &http.Client{Transport: memoryTransport(func(req *http.Request) (*http.Response, error) {
		calls.Add(1)
		if req.Header.Get("Authorization") != "Bearer never-leak-memory-key" {
			t.Error("missing server credential")
		}
		if req.GetBody != nil {
			t.Error("POST can replay")
		}
		if fail {
			return nil, errors.New("unknown paid response")
		}
		var body map[string]json.RawMessage
		must(json.NewDecoder(req.Body).Decode(&body))
		var response any
		if strings.HasSuffix(req.URL.Path, "/embeddings") {
			var texts []string
			must(json.Unmarshal(body["input"], &texts))
			data := []any{}
			for i := range texts {
				data = append(data, map[string]any{"index": i, "embedding": []float64{1, 0, 0}})
			}
			response = map[string]any{"data": data, "usage": map[string]int{"prompt_tokens": 50}}
		} else {
			response = map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": `{"memory":[{"text":"The user explicitly wants this canvas to retain a photographic style in future."}]}`}}}}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw(response))), Header: http.Header{"Content-Type": []string{"application/json"}}}, nil
	})}
	setting, e := s.MemorySetting(ctx)
	must(e)
	setting.Enabled = true
	setting.ExtractionModelID = model.ID
	setting.EmbeddingConnectionID = connection.ID
	setting.EmbeddingModel = "fixture-embedding"
	setting.EmbeddingDimensions = 3
	setting.EmbeddingCost = "2"
	setting.EmbeddingCurrency = "CNY"
	stale := setting
	setting, e = s.SaveMemorySetting(ctx, setting)
	must(e)
	if calls.Load() != 0 {
		t.Fatal("save dispatched a paid request")
	}
	if _, e = s.SaveMemorySetting(ctx, stale); !errors.Is(e, ErrConflict) {
		t.Fatalf("stale save: %v", e)
	}
	invalid := setting
	invalid.EmbeddingDimensions = 0
	if _, e = s.SaveMemorySetting(ctx, invalid); !errors.Is(e, ErrInvalid) {
		t.Fatalf("invalid dimension: %v", e)
	}
	reload, e := s.MemorySetting(ctx)
	must(e)
	if reload.Version != setting.Version || reload.EmbeddingDimensions != 3 {
		t.Fatal("failed save was not atomic")
	}
	var mem *memorySnapshot
	must(db.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error { var err error; mem, err = s.resolveMemory(tx, setting); return err }))
	for _, user := range []string{"memory-user", "memory-other"} {
		must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test", PasswordHash: "fixture", Role: "user"}).Error)
	}
	c1, c2, c3 := id(), id(), id()
	_, e = canvas.New(db.ORM).Create(ctx, "memory-user", c1, "First")
	must(e)
	_, e = canvas.New(db.ORM).Create(ctx, "memory-user", c2, "Second")
	must(e)
	_, e = canvas.New(db.ORM).Create(ctx, "memory-other", c3, "Other")
	must(e)
	newRun := func(user, canvasID string) Run {
		t.Helper()
		must(db.ORM.Model(&Run{}).Where("status=?", "running").Update("status", "succeeded").Error)
		session := Session{ID: id(), UserID: user, ModelID: model.ID, Title: "Memory fixture", MediaOptions: MediaOptions{}}
		must(db.ORM.Create(&session).Error)
		r := Run{ID: id(), SessionID: session.ID, UserID: user, ModelID: model.ID, ConnectionID: connection.ID,
			RequestID: id(), InputHash: "fixture", Turn: 1, ModelRevision: "chat-v1:1",
			Status: "running", Phase: "starting", AgentID: "main", RecoveryAction: "none", WorkerMaxAttempts: 3,
			MediaOptions: MediaOptions{Context: &canvas.AgentContext{CanvasID: canvasID, SelectedNodeIDs: []string{}}},
		}
		r.RootRunID = r.ID
		// Completion reads the accepted snapshot even after the memory deadline.
		sealed, err := ms.SealExecution(r.ID, snapshot{Memory: mem})
		must(err)
		r.EncryptedSnapshot = sealed
		if billing {
			r.BillingProtocol = 1
		}
		must(db.ORM.Create(&r).Error)
		if billing {
			_, e := credits.BeginExecutionTx(db.ORM, credits.ExecutionInput{BusinessID: "run:" + r.ID, ScopeID: scope.PersonalID(user), ActorID: user, ModelID: r.ModelID, TemplateRevision: r.ModelRevision, InputHash: r.InputHash, Kind: "agent", Action: "inference", Parameters: map[string]any{}, BudgetCalls: 20})
			must(e)
		}
		must(s.message(db.ORM, r.ID, "user", raw(map[string]string{"text": "以后这个画布都保持摄影风"}), raw(map[string]any{"role": "user", "content": "以后这个画布都保持摄影风", "timestamp": 1})))
		return r
	}
	first := newRun("memory-user", c1)
	if billing {
		must(db.ORM.Transaction(func(tx *gorm.DB) error {
			ok, err := platform.ChannelAvailable(tx, connection.ID, 1, "")
			if err != nil || ok {
				t.Fatal("active Agent slot not counted", err)
			}
			ok, err = platform.ChannelAvailable(tx, connection.ID, 1, first.ID)
			if err != nil || !ok {
				t.Fatal("same-run embedding cannot borrow slot", err)
			}
			err = tx.Exec("UPDATE sales_groups SET all_channels=false,channels='[]' WHERE id='default'").Error
			if err != nil {
				return err
			}
			_, err = credits.EmbeddingPriceTx(tx, first.UserID, connection.ID, setting.EmbeddingModel, "CNY", "2")
			if !errors.Is(err, credits.ErrForbidden) {
				t.Fatal("excluded embedding", err)
			}
			return tx.Exec("UPDATE sales_groups SET channels=jsonb_build_array(?::text) WHERE id='default'",
				connection.ID).Error
		}))
	}
	result, e := s.memoryContext(ctx, first, snapshot{Memory: mem}, "add")
	must(e)
	if !strings.Contains(string(result), "photographic") {
		t.Fatalf("Mem0 did not persist result: %s", result)
	}
	before := calls.Load()
	again, e := s.memoryContext(ctx, first, snapshot{Memory: mem}, "add")
	must(e)
	if calls.Load() != before || !bytes.Equal(again, result) {
		t.Fatal("committed operation replayed")
	}
	next := newRun("memory-user", c1)
	found, e := s.memoryContext(ctx, next, snapshot{Memory: mem}, "search")
	must(e)
	if !strings.Contains(string(found), "photographic") {
		t.Fatalf("cross-chat recall failed: %s", found)
	}
	for _, owner := range [][2]string{{"memory-user", c2}, {"memory-other", c3}} {
		r := newRun(owner[0], owner[1])
		value, e := s.memoryContext(ctx, r, snapshot{Memory: mem}, "search")
		must(e)
		if string(value) != "[]" {
			t.Fatalf("scope leak: %s", value)
		}
	}
	changed := *mem
	changed.Namespace = "new-embedding-model"
	value, e := s.memoryContext(ctx, newRun("memory-user", c1), snapshot{Memory: &changed}, "search")
	must(e)
	if string(value) != "[]" {
		t.Fatal("mixed embedding namespaces")
	}
	forged := newRun("memory-other", c1)
	if _, e = s.memoryContext(ctx, forged, snapshot{Memory: mem}, "search"); e == nil {
		t.Fatal("foreign canvas authorized")
	}
	broken := newRun("memory-user", c1)
	fail = true
	if _, e = s.memoryContext(ctx, broken, snapshot{Memory: mem}, "search"); e == nil {
		t.Fatal("unknown provider success")
	}
	before = calls.Load()
	if _, e = s.memoryContext(ctx, broken, snapshot{Memory: mem}, "search"); e == nil || calls.Load() != before {
		t.Fatal("unknown POST retried")
	}
	if billing {
		var charges []credits.ExecutionCharge
		must(db.ORM.Where("kind='memory'").Find(&charges).Error)
		completed, unknown, embedding := 0, 0, 0
		for _, c := range charges {
			if c.Mode != "shadow" || (c.Action == "embedding" && c.Amount != nil) {
				t.Fatalf("unexpected customer charge for %s", c.Action)
			}
			if c.Action == "memory_extraction" && c.State == "settled" && (c.Amount == nil || *c.Amount != 2000) {
				t.Fatal("missing extraction price on settled shadow charge")
			}
			if c.State == "settled" {
				completed++
			}
			if c.State == "uncertain" {
				unknown++
			}
			if c.Action == "embedding" && c.PricingStatus == "unpriced" && c.PricingReason == "platform_embedding" {
				embedding++
			}
		}
		var covered int64
		must(db.ORM.Table("credit_execution_charges").
			Where("action='embedding' AND usage->>'prompt_tokens'='50'").
			Where("price_snapshot #>> '{supplier,rates,input}'='2'").Count(&covered).Error)
		if covered == 0 {
			t.Fatal("embedding rate or usage missing")
		}
		must(db.ORM.Create(&auth.User{ID: "memory-auditor", Email: "auditor@example.test", PasswordHash: "fixture",
			Role: "admin"}).Error)
		report, err := (&credits.Service{DB: db.ORM}).Report(ctx, "memory-auditor",
			credits.FinanceFilter{Days: 1, Action: "embedding"})
		must(err)
		if report.Total.EmbeddingCovered != int(covered) || report.Total.EmbeddingCNY == "0" ||
			report.Total.Revenue != "0" {
			t.Fatalf("platform embedding cost: %+v", report.Total)
		}
		team := id()
		_, err = (&teams.Service{DB: db.ORM}).Create(ctx, first.UserID, team, "Memory team")
		must(err)
		root := first
		root.ID = id()
		_, err = credits.BeginExecutionTx(db.ORM, credits.ExecutionInput{BusinessID: "run:" + root.ID,
			ScopeID: scope.TeamID(team), ActorID: root.UserID, ModelID: root.ModelID,
			TemplateRevision: root.ModelRevision,
			InputHash:        root.InputHash, Kind: "agent", Action: "inference", Parameters: map[string]any{},
			BudgetCalls: 20})
		must(err)
		call := memoryCall{OperationID: id(), ID: 1, Kind: "embedding", ConnectionID: connection.ID}
		must(beginMemoryBillingTx(db.ORM, root, *mem, call, "allowed"))
		var child credits.ExecutionCharge
		must(db.ORM.First(&child, "business_id=?", memoryBusiness(call)).Error)
		if child.Mode != "shadow" || child.Amount != nil {
			t.Fatal("team paid for embedding")
		}
		rollback := errors.New("restore allowed channels")
		err = db.ORM.Transaction(func(tx *gorm.DB) error {
			if err := tx.Exec("UPDATE sales_groups SET channels='[]' WHERE id='default'").Error; err != nil {
				return err
			}
			call.ID++
			if err := beginMemoryBillingTx(tx, root, *mem, call, "denied"); !errors.Is(err, credits.ErrForbidden) {
				t.Fatal("team bypassed caller channel grant", err)
			}
			return rollback
		})
		if !errors.Is(err, rollback) {
			t.Fatal(err)
		}
		if completed == 0 || unknown == 0 || embedding == 0 {
			t.Fatal(completed, unknown, embedding)
		}
		for _, table := range []string{"credit_entries", "credit_operations", "credit_reservations"} {
			var n int64
			must(db.ORM.Table(table).Count(&n).Error)
			if n != 0 {
				t.Fatal("shadow memory changed monetary ledger", table)
			}
		}
	}
	fail = false
	// Compression keeps the encrypted originals and cannot cut at a tool receipt.
	r := newRun("memory-user", c1)
	must(s.message(db.ORM, r.ID, "assistant", raw(map[string]any{}), raw(map[string]any{
		"role": "assistant",
		"content": []any{map[string]any{
			"type": "toolCall", "id": "read", "name": "ogc_read_canvas", "arguments": map[string]any{},
		}},
	})))
	must(s.message(db.ORM, r.ID, "toolResult", raw(map[string]any{}), raw(map[string]any{"role": "toolResult", "toolCallId": "read", "content": []any{map[string]string{"type": "text", "text": "canvas data"}}})))
	must(s.message(db.ORM, r.ID, "user", raw(map[string]any{}), raw(map[string]any{"role": "user", "content": "new request"})))
	contextBefore, e := s.modelContext(ctx, r)
	must(e)
	receivedCompaction(t, db.ORM, r.ID, "1")
	if e = s.saveCompaction(
		ctx,
		r,
		raw(map[string]any{"firstKeptMessageId": contextBefore.IDs[2], "summary": "bad cut"}),
	); !errors.Is(
		e,
		ErrInvalid,
	) {
		t.Fatal("orphan receipt cut accepted")
	}
	must(s.saveCompaction(ctx, r, raw(map[string]any{"firstKeptMessageId": contextBefore.IDs[3], "summary": "preserve node scope; no approval"})))
	after, e := s.modelContext(ctx, r)
	must(e)
	if len(after.Messages) != 1 || after.Summary != "preserve node scope; no approval" {
		t.Fatal("checkpoint not restored")
	}
	var originalCount int64
	must(db.ORM.Model(&Message{}).Where("run_id=?", r.ID).Count(&originalCount).Error)
	if originalCount != 4 {
		t.Fatal("compression destroyed original messages")
	}
	var cp Compaction
	must(db.ORM.Where("run_id=?", r.ID).First(&cp).Error)
	if bytes.Contains(cp.EncryptedSummary, []byte("preserve node")) {
		t.Fatal("plaintext summary")
	}
	// A deliberate history deletion must also remove its now-unusable derived checkpoint.
	must(db.ORM.Where("run_id=?", r.ID).Delete(&Message{}).Error)
	var remaining int64
	must(db.ORM.Model(&Compaction{}).Where("run_id=?", r.ID).Count(&remaining).Error)
	if remaining != 0 {
		t.Fatal("orphan compaction after history cleanup")
	}
	t.Run("failed context and compaction", func(t *testing.T) {
		exerciseRecoveryContext(t, ctx, s, newRun("memory-user", c1))
	})
	t.Run("memory write deadline preserves completion", func(t *testing.T) {
		exerciseMemoryWriteDeadline(t, ctx, s, newRun("memory-user", c1), snapshot{Memory: mem})
	})
}

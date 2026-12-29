package httpapitest

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
)

func TestAgentUsageIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	must(err)
	defer db.Close()
	must(database.Migrate(ctx, db))
	accounts := auth.New(db.ORM, "http://127.0.0.1:3040", nil)
	const password = "Usage test fixture 123!"
	hash, err := auth.HashPassword(password)
	must(err)
	for _, id := range []string{"usage-test", "usage-other", "usage-empty"} {
		must(db.ORM.Create(&auth.User{ID: id, Email: id + "@example.test", PasswordHash: hash, Role: "user"}).Error)
	}
	year, month, day := time.Now().In(time.FixedZone("Beijing", 8*60*60)).Date()
	today := time.Date(year, month, day, 0, 0, 0, 0, time.FixedZone("Beijing", 8*60*60))
	start := today.AddDate(0, -11, 1-today.Day())
	seedAgentUsage(t, db, start, today)

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	agentapi.Register(router, accounts, &agent.Service{DB: db})
	request := func(user string, status int) agent.UsageSummary {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/v1/agent/usage?userId=usage-other", nil)
		if user != "" {
			_, token, err := accounts.Login(ctx, user+"@example.test", password)
			must(err)
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("usage: got %d, want %d: %s", w.Code, status, w.Body.String())
		}
		var summary agent.UsageSummary
		if status == http.StatusOK {
			if w.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("usage must not be cached by HTTP intermediaries")
			}
			must(json.Unmarshal(w.Body.Bytes(), &summary))
		}
		return summary
	}
	request("", http.StatusUnauthorized)
	summary := request("usage-test", http.StatusOK)
	want := agent.UsageSummary{StartDate: start.Format(time.DateOnly), EndDate: today.Format(time.DateOnly),
		MissingUsage: 1, TotalSessions: 3, TotalTokens: 215, Days: []agent.UsageDay{
			{Date: start.Format(time.DateOnly), Sessions: 1, Tokens: 25},
			{Date: today.AddDate(0, 0, -1).Format(time.DateOnly), Sessions: 0, Tokens: 15},
			{Date: today.Format(time.DateOnly), Sessions: 1, Tokens: 150},
		}}
	if !reflect.DeepEqual(summary, want) {
		t.Fatalf("usage mismatch: got %+v, want %+v", summary, want)
	}
	if other := request("usage-other", http.StatusOK); other.TotalSessions != 1 || other.TotalTokens != 700 {
		t.Fatalf("other account usage: %+v", other)
	}
	if empty := request("usage-empty", http.StatusOK); empty.TotalSessions != 0 || empty.TotalTokens != 0 ||
		empty.Days == nil || len(empty.Days) != 0 {
		t.Fatalf("empty account usage: %+v", empty)
	}
}

func seedAgentUsage(t *testing.T, db *database.DB, start, today time.Time) {
	t.Helper()
	insert := func(query string, args ...any) string {
		t.Helper()
		var result string
		if err := db.ORM.Raw(query+" RETURNING id::text", args...).Scan(&result).Error; err != nil {
			t.Fatal(err)
		}
		return result
	}
	connection := insert(`INSERT INTO provider_connections(name, provider, base_url, encrypted_key)
		VALUES ('Usage fixture', 'openai-compatible', 'https://example.test', '\x00')`)
	model := insert(`INSERT INTO published_models(connection_id, template_id, upstream_model, chat_config, name)
		VALUES (?, 'openai-compatible:chat', 'fixture', '{}', 'Usage fixture')`, connection)
	session := func(user string, internal bool, at time.Time) string {
		return insert(`INSERT INTO agent_sessions(id, user_id, model_id, internal, created_at)
			VALUES (gen_random_uuid(), ?, ?, ?, ?)`, user, model, internal, at)
	}
	run := func(sessionID, user string, turn int, at time.Time) string {
		return insert(`INSERT INTO agent_runs(id, root_run_id, session_id, user_id, request_id, model_id,
			connection_id, input_hash, turn, model_revision, encrypted_snapshot, status, phase, created_at)
			SELECT id, id, ?, ?, gen_random_uuid(), ?, ?, 'fixture', ?, 'fixture', '\x00', 'succeeded', 'finished', ?
			FROM (SELECT gen_random_uuid() AS id) AS run_id`, sessionID, user, model, connection, turn, at)
	}
	call := func(runID, kind, usage string, at time.Time) string {
		return insert(`INSERT INTO agent_steps(run_id, kind, call_id, input_hash, status, usage, created_at)
			VALUES (?, ?, gen_random_uuid()::text, 'fixture', 'completed', ?::jsonb, ?)`, runID, kind, usage, at)
	}
	receipt := func(runID, callID, usage string) {
		insert(`INSERT INTO credit_execution_charges(id, business_id, scope_id, actor_id, model_id,
			template_revision, input_hash, kind, action, mode, pricing_status, state, usage)
			VALUES (gen_random_uuid(), ?, 'personal:usage-test', 'usage-test', ?, 'fixture', 'fixture',
			'agent_model', 'inference', 'shadow', 'unpriced', 'settled', ?::jsonb)`,
			"model:"+runID+":"+callID, model, usage)
	}
	yesterday := today.Add(-time.Minute)
	old := start.Add(-time.Minute)
	main := session("usage-test", false, today)
	first := run(main, "usage-test", 1, today)
	second := run(main, "usage-test", 2, today)
	receipt(first, call(first, "model", `{"total_tokens":100,"prompt_tokens":40}`, today), `{"total_tokens":100}`)
	call(second, "model", `{"prompt_tokens":30,"completion_tokens":20}`, today)
	call(second, "model", `{}`, today)
	call(second, "tool", `{"total_tokens":500}`, today)
	delegate := run(session("usage-test", true, yesterday), "usage-test", 1, yesterday)
	receipt(delegate, call(delegate, "model", `{}`, yesterday), `{"input_tokens":8,"output_tokens":2}`)
	operation := insert(`INSERT INTO agent_memory_operations(id, run_id, action, status)
		VALUES (gen_random_uuid(), ?, 'search', 'completed')`, delegate)
	insert(`INSERT INTO agent_memory_calls(operation_id, connection_id, kind, status, usage, created_at)
		VALUES (?, ?, 'llm', 'completed', '{"total_tokens":5}'::jsonb, ?)`, operation, connection, yesterday)
	call(run(session("usage-test", false, old), "usage-test", 1, old), "model", `{"total_tokens":25}`, old)
	call(run(session("usage-test", false, start), "usage-test", 1, start), "model", `{"total_tokens":25}`, start)
	call(run(session("usage-other", false, today), "usage-other", 1, today), "model", `{"total_tokens":700}`, today)
}

package httpapitest

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/database"
)

func TestAgentEventsMigrationUpgradeAndRollback(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	if !strings.Contains(dsn, "/opengencanvas_auth_test_") {
		t.Fatal("isolated test database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tx, err := db.SQL.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	execSQL := func(sql string) {
		t.Helper()
		if _, e := tx.ExecContext(ctx, sql); e != nil {
			t.Fatal(e)
		}
	}
	// Transaction-local schema tests the actual migration against pre-event rows,
	// without changing the database's Goose version or other integration fixtures.
	execSQL("CREATE SCHEMA agent_migration_fixture; SET LOCAL search_path = agent_migration_fixture; CREATE TABLE users(id text PRIMARY KEY); CREATE TABLE published_models(id uuid PRIMARY KEY); CREATE TABLE provider_connections(id uuid PRIMARY KEY)")
	migration := func(file string) (string, string) {
		t.Helper()
		b, e := os.ReadFile("../../database/migrations/" + file)
		if e != nil {
			t.Fatal(e)
		}
		parts := strings.Split(string(b), "-- +goose Down")
		if len(parts) != 2 {
			t.Fatal("migration missing down")
		}
		return strings.TrimPrefix(parts[0], "-- +goose Up"), parts[1]
	}
	legacy, _ := migration("00008_agent_execution.sql")
	execSQL(legacy)
	execSQL(`INSERT INTO users VALUES ('u');
 INSERT INTO published_models VALUES ('00000000-0000-4000-8000-000000000001');
 INSERT INTO provider_connections VALUES ('00000000-0000-4000-8000-000000000002');
 INSERT INTO agent_sessions(id,user_id,model_id) VALUES ('00000000-0000-4000-8000-000000000003','u','00000000-0000-4000-8000-000000000001');
 INSERT INTO agent_runs(id,session_id,user_id,request_id,input_hash,turn,model_id,model_revision,connection_id,encrypted_snapshot,status)
 VALUES ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000003','u','00000000-0000-4000-8000-000000000005','h',1,'00000000-0000-4000-8000-000000000001','r','00000000-0000-4000-8000-000000000002','cipher','uncertain');
 INSERT INTO agent_steps(run_id,kind,call_id,input_hash,status,result) VALUES
 ('00000000-0000-4000-8000-000000000004','model','1','h','sending',null),
 ('00000000-0000-4000-8000-000000000004','tool','call','h','completed','{"isError":true,"details":{"error":"artifact_not_found"}}');`)
	up, down := migration("00010_agent_events.sql")
	execSQL(up)
	var valid bool
	if e := tx.QueryRowContext(ctx, "SELECT phase = 'finished' AND root_run_id = id AND recovery_action = 'check_result' AND event_cursor = 0 AND worker_attempt = 0 AND started_at IS NULL FROM agent_runs").Scan(&valid); e != nil || !valid {
		t.Fatal("legacy run backfill", e)
	}
	if e := tx.QueryRowContext(ctx, "SELECT bool_and(CASE WHEN kind = 'model' THEN outcome = 'uncertain' ELSE outcome = 'error' AND error_code = 'artifact_not_found' END) FROM agent_steps").Scan(&valid); e != nil || !valid {
		t.Fatal("legacy outcome backfill", e)
	}
	var count int
	if e := tx.QueryRowContext(ctx, "SELECT count(*) FROM agent_events").Scan(&count); e != nil || count != 0 {
		t.Fatal("fabricated historical events", e)
	}
	execSQL(down)
	if e := tx.QueryRowContext(ctx, "SELECT count(*) FROM agent_steps").Scan(&count); e != nil || count != 2 {
		t.Fatal("rollback removed legacy history", e)
	}
	execSQL(up)
	continuationUp, continuationDown := migration("00025_agent_continuations.sql")
	execSQL(continuationUp)
	if e := tx.QueryRowContext(ctx, "SELECT execution_generation = 0 AND execution_milliseconds = 0 AND wait_ids = '[]'::jsonb AND wait_kind = '' FROM agent_runs").Scan(&valid); e != nil || !valid {
		t.Fatal("continuation legacy defaults", e)
	}
	execSQL("SAVEPOINT agent_wait_rollback; UPDATE agent_runs SET status='waiting_input'")
	if _, e := tx.ExecContext(ctx, continuationDown); e == nil {
		t.Fatal("rollback discarded an unresolved wait")
	}
	execSQL("ROLLBACK TO SAVEPOINT agent_wait_rollback")
	execSQL(continuationDown)
	execSQL(continuationUp)
}

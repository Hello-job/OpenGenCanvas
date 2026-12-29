package database

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"
)

func TestAgentSessionCanvasScopeMigration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
	db, err := Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tx, err := db.SQL.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(ctx, `CREATE SCHEMA agent_scope_backfill_test;
 SET LOCAL search_path TO agent_scope_backfill_test;
 CREATE TABLE agent_sessions(id text PRIMARY KEY,user_id text,director_canvas_id uuid,studio_project_id uuid);
 CREATE TABLE agent_runs(session_id text,media_options jsonb);
 INSERT INTO agent_sessions(id,user_id) VALUES ('a','u'),('mixed','u'),('standalone','u'),
 ('empty','u'),('attached','u'),('old','u'),('invalid','u');
 INSERT INTO agent_runs VALUES
 ('a','{"context":{"canvasId":"a0000000-0000-4000-8000-000000000001"}}'),
 ('a','{"context":{"canvasId":"a0000000-0000-4000-8000-000000000001"}}'),
 ('mixed','{"context":{"canvasId":"a0000000-0000-4000-8000-000000000001"}}'),
 ('mixed','{"context":{"canvasId":"b0000000-0000-4000-8000-000000000001"}}'),
 ('standalone','{}'),('attached','{}'),
 ('attached','{"context":{"canvasId":"a0000000-0000-4000-8000-000000000001"}}'),
 ('old','{"canvas":{"canvasId":"a0000000-0000-4000-8000-000000000001"}}'),
 ('invalid','{"canvas":{"canvasId":"not-a-uuid"}}');`)
	if err != nil {
		t.Fatal(err)
	}
	source, err := migrations.ReadFile("migrations/00063_agent_session_canvas_scope.sql")
	if err != nil {
		t.Fatal(err)
	}
	up, down, ok := strings.Cut(string(source), "-- +goose Down")
	if !ok {
		t.Fatal("missing Down migration")
	}
	if _, err = tx.ExecContext(ctx, up); err != nil {
		t.Fatal(err)
	}
	rows, err := tx.QueryContext(ctx,
		"SELECT id,coalesce(canvas_id::text,''),scope_conflict FROM agent_sessions ORDER BY id")
	if err != nil {
		t.Fatal(err)
	}
	scopes := map[string]string{}
	conflicts := map[string]bool{}
	for rows.Next() {
		var id, scope string
		var conflict bool
		if err = rows.Scan(&id, &scope, &conflict); err != nil {
			t.Fatal(err)
		}
		scopes[id] = scope
		conflicts[id] = conflict
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	rows.Close()
	for _, id := range []string{"a", "old"} {
		if scopes[id] != "a0000000-0000-4000-8000-000000000001" || conflicts[id] {
			t.Fatal("lost single scope", id)
		}
	}
	for _, id := range []string{"mixed", "attached", "invalid"} {
		if scopes[id] != "" || !conflicts[id] {
			t.Fatal("mixed history was assigned", id)
		}
	}
	for _, id := range []string{"standalone", "empty"} {
		if scopes[id] != "" || conflicts[id] {
			t.Fatal("standalone migration", id)
		}
	}
	if _, err = tx.ExecContext(ctx, down); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.ExecContext(ctx, up); err != nil {
		t.Fatal("migration could not reapply", err)
	}
}

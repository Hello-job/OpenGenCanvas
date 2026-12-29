package database

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"
)

func TestAgentPluginMigration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("isolated PostgreSQL required")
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
	_, err = tx.ExecContext(ctx, `CREATE SCHEMA plugin_backfill_test;
 SET LOCAL search_path TO plugin_backfill_test;
 CREATE TABLE users(id text PRIMARY KEY);
 CREATE TABLE feishu_connections(user_id text PRIMARY KEY REFERENCES users(id), credentials text,
 selected_capabilities jsonb);
 CREATE TABLE agent_sessions(id text PRIMARY KEY);
 INSERT INTO users VALUES ('existing'),('new');
 INSERT INTO feishu_connections VALUES ('existing','encrypted-fixture','["read_docx_link"]');
 INSERT INTO agent_sessions VALUES ('legacy');`)
	if err != nil {
		t.Fatal(err)
	}
	source, err := migrations.ReadFile("migrations/00065_agent_plugins.sql")
	if err != nil {
		t.Fatal(err)
	}
	up, down, ok := strings.Cut(string(source), "-- +goose Down")
	if !ok {
		t.Fatal("missing down migration")
	}
	if _, err = tx.ExecContext(ctx, up); err != nil {
		t.Fatal(err)
	}
	var enabled, installed bool
	var count int
	var credential, capabilities string
	if err = tx.QueryRowContext(ctx, "SELECT installed,enabled FROM plugin_installations WHERE user_id='existing'").
		Scan(&installed, &enabled); err != nil {
		t.Fatal(err)
	}
	if !installed || !enabled {
		t.Fatal("existing integration was silently disabled")
	}
	err = tx.QueryRowContext(ctx, "SELECT count(*) FROM plugin_installations WHERE user_id='new'").Scan(&count)
	if err != nil || count != 0 {
		t.Fatal("new user silently gained installation", err)
	}
	if err = tx.QueryRowContext(ctx,
		"SELECT credentials,selected_capabilities::text FROM feishu_connections").
		Scan(&credential, &capabilities); err != nil {
		t.Fatal(err)
	}
	if credential != "encrypted-fixture" || capabilities != `["read_docx_link"]` {
		t.Fatal("migration changed original grant")
	}
	var inherited bool
	err = tx.QueryRowContext(ctx, "SELECT plugin_ids IS NULL FROM agent_sessions").Scan(&inherited)
	if err != nil || !inherited {
		t.Fatal("legacy session unexpectedly got explicit selection", err)
	}
	if _, err = tx.ExecContext(ctx, down); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.ExecContext(ctx, up); err != nil {
		t.Fatal("migration cannot reapply", err)
	}
}

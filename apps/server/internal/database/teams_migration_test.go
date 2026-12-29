package database

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
)

func TestTeamsMigrationBackfillsPersonalScopes(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated opengencanvas_auth_test_* database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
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
	// Exercise the shipped migration against preexisting identities in a private,
	// transactional schema; no production migration version is rolled back.
	_, err = tx.ExecContext(ctx, `CREATE SCHEMA teams_backfill_test;
 SET LOCAL search_path TO teams_backfill_test;
 CREATE TABLE users(id text PRIMARY KEY);
 CREATE TABLE canvases(id text PRIMARY KEY,owner_id text REFERENCES users(id));
 INSERT INTO users VALUES ('legacy-a'),('legacy-b');
 INSERT INTO canvases VALUES ('legacy-canvas','legacy-a');`)
	if err != nil {
		t.Fatal(err)
	}
	source, err := migrations.ReadFile("migrations/00042_teams_scopes.sql")
	if err != nil {
		t.Fatal(err)
	}
	up, _, ok := strings.Cut(string(source), "-- +goose Down")
	if !ok {
		t.Fatal("missing Down marker")
	}
	if _, err = tx.ExecContext(ctx, up); err != nil {
		t.Fatal(err)
	}
	var n int
	if err = tx.QueryRowContext(ctx, `SELECT count(*) FROM resource_scopes WHERE kind='personal' AND id='personal:' || user_id AND team_id IS NULL`).Scan(&n); err != nil || n != 2 {
		t.Fatal("personal scope backfill", n, err)
	}
	var owner string
	if err = tx.QueryRowContext(ctx, `SELECT owner_id FROM canvases WHERE id='legacy-canvas'`).Scan(&owner); err != nil || owner != "legacy-a" {
		t.Fatal("personal resource ownership changed", owner, err)
	}
	if _, err = tx.ExecContext(ctx, "SAVEPOINT invalid_scope"); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.ExecContext(ctx, `UPDATE resource_scopes SET id='personal:forged' WHERE user_id='legacy-a'`); err == nil {
		t.Fatal("scope identity constraint missing")
	}
	if _, err = tx.ExecContext(ctx, "ROLLBACK TO SAVEPOINT invalid_scope"); err != nil {
		t.Fatal(err)
	}
}

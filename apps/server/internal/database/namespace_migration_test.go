package database

import (
	"context"
	"os"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/legacy"
)

func TestMemoryNamespaceUpgrade(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires a fresh isolated database")
	}
	ctx := context.Background()
	db, err := Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var allowed bool
	err = db.SQL.QueryRowContext(ctx, `SELECT starts_with(current_database(),'opengencanvas_auth_test_')
 AND NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname=current_schema())`).Scan(&allowed)
	if err != nil || !allowed {
		t.Fatal("requires a fresh isolated database", err)
	}

	p, err := migrationProvider(db.SQL)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = p.UpTo(ctx, 166); err != nil {
		t.Fatal(err)
	}
	prior := strings.ToLower(legacy.ProductName)
	tables := []string{"_memories", "_memories_entities"}
	for _, suffix := range tables {
		_, err = db.SQL.ExecContext(ctx, "INSERT INTO "+prior+suffix+
			` VALUES (gen_random_uuid(), '[1,2,3]', '{"user_id":"scope"}')`)
		if err != nil {
			t.Fatal(err)
		}
	}
	check := func(prefix string) {
		t.Helper()
		for _, suffix := range tables {
			name := prefix + suffix
			var valid bool
			err := db.SQL.QueryRowContext(ctx, `SELECT vector::text = '[1,2,3]' AND payload->>'user_id' = 'scope'
 AND to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL FROM `+name,
				name+"_pkey", name+"_scope").Scan(&valid)
			if err != nil || !valid {
				t.Fatalf("%s was not preserved: %v", name, err)
			}
		}
	}
	if _, err = p.UpTo(ctx, 167); err != nil {
		t.Fatal(err)
	}
	check("opengencanvas")
	if _, err = p.DownTo(ctx, 166); err != nil {
		t.Fatal(err)
	}
	check(prior)
	for range 2 {
		if err = Migrate(ctx, db); err != nil {
			t.Fatal(err)
		}
		check("opengencanvas")
	}
}

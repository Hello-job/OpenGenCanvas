package agent

import (
	"context"
	"errors"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
)

// A continuation already owns a connection and the run lock. Even with no
// spare connections, the authorized task lookup must run on that transaction.
func TestMediaWaitPoolSaturation(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool := database.DefaultPool()
	pool.MaxOpen, pool.MaxIdle = 2, 1
	db, err := database.OpenWithPool(ctx, dsn, pool)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	other, err := db.SQL.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	ctx, stop := context.WithTimeout(ctx, 2*time.Second)
	defer stop()
	tx := db.ORM.WithContext(ctx).Begin()
	if tx.Error != nil {
		t.Fatal(tx.Error)
	}
	defer tx.Rollback()
	// A transaction-local request points at a missing task. GetTx must reach
	// the real scope lookup and correctly deny it, without a second checkout.
	req, run, task := id(), id(), id()
	err = tx.Exec(`CREATE TEMP TABLE agent_media_requests ON COMMIT DROP AS
		SELECT ?::uuid AS id, ?::uuid AS run_id, 'user'::text AS user_id,
		'approved'::text AS status, ?::uuid AS generation_task_id, now() AS created_at`, req, run, task).Error
	if err != nil {
		t.Fatal(err)
	}
	before := db.SQL.Stats()
	if before.MaxOpenConnections != 2 || before.InUse != 2 {
		t.Fatal(before)
	}
	s := &Service{DB: db, Media: &generation.Service{DB: db}}
	_, _, err = s.mediaWaitState(tx, Run{ID: run, UserID: "user"}, []string{req})
	if !errors.Is(err, generation.ErrNotFound) || db.SQL.Stats().WaitCount != before.WaitCount {
		t.Fatalf("task lookup failed under pool pressure: %v, stats=%+v", err, db.SQL.Stats())
	}
}

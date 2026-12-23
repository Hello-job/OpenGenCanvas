package httpapitest

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"testing"

	"gorm.io/gorm"
	"openmera.local/server/internal/agent"
	"openmera.local/server/internal/credits"
)

// Exercise the same admission and ledger functions used when an Agent proposal is
// accepted. Reuse this fixture's fixed per-request rule to isolate wallet behavior.
func testRunMediaLimit(t *testing.T, ctx context.Context, s *agent.Service, run agent.Run, model, revision string) {
	t.Helper()
	root := "run:" + run.ID
	admit := func(approval string, first, count int) error {
		return credits.Admission(credits.WithConfirmation(ctx, approval), s.DB, func(tx *gorm.DB, _ *sql.Tx) error {
			for i := first; i < first+count; i++ {
				business := "media:budget-fixture-" + strconv.Itoa(i)
				_, err := credits.BeginExecutionTx(tx, credits.ExecutionInput{
					BusinessID: business, ParentBusinessID: root, ScopeID: "personal:agent-test-user",
					ActorID: "agent-test-user",
					ModelID: model, TemplateRevision: revision, InputHash: business, Kind: "image", Action: "inference",
				})
				if err != nil {
					return err
				}
			}
			return nil
		})
	}
	check := func(expected int64) {
		t.Helper()
		var r credits.Reservation
		if err := s.DB.ORM.First(&r, "business_id=?", root).Error; err != nil || r.Amount != expected {
			t.Fatalf("root hold %d want %d: %v", r.Amount, expected, err)
		}
	}
	var pending *credits.ConfirmationRequired
	if err := admit("request", 0, 2); !errors.As(err, &pending) || pending.Amount != 2500 ||
		pending.Remaining != "17500" || pending.RunLimit != "20000" {
		t.Fatalf("batch approval: %+v %v", pending, err)
	}
	check(20000)
	if err := admit(pending.ID, 0, 2); err != nil {
		t.Fatal(err)
	}
	if err := admit(pending.ID, 0, 2); err != nil {
		t.Fatal("replay", err)
	}
	check(17500)
	advance := func(index, outcome string) {
		t.Helper()
		err := s.DB.ORM.Transaction(func(tx *gorm.DB) error {
			return credits.AdvanceExecutionTx(tx, "media:budget-fixture-"+index, outcome, "fixture", nil)
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	advance("0", "sent")
	advance("0", "uncertain")
	if err := admit("request", 2, 15); !errors.Is(err, credits.ErrRunLimit) {
		t.Fatalf("unknown outcome or cumulative limit lost: %v", err)
	}
	check(17500)
	advance("1", "failed")
	if err := admit("request", 2, 15); !errors.As(err, &pending) || pending.Remaining != "0" {
		t.Fatalf("released allowance unavailable: %v", err)
	}
	advance("0", "rejected")
}

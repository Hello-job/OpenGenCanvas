package jobs

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"io"
	"log/slog"
	"os"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/database"
)

func TestRiverRoundTripAndRollback(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to an isolated PostgreSQL database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	db, err := database.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatalf("repeated migration: %v", err)
	}
	client, err := New(db, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	if err := client.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer func() {
		stopCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		if err := client.Stop(stopCtx); err != nil {
			t.Error(err)
		}
	}()

	assertAbsent := func(t *testing.T, id string, jobID int64) {
		t.Helper()
		var run DiagnosticRun
		if err := db.ORM.WithContext(ctx).Where(&DiagnosticRun{ID: id}).First(&run).Error; !errors.Is(err, gorm.ErrRecordNotFound) {
			t.Fatalf("business row escaped transaction boundary: %v", err)
		}
		if jobID != 0 {
			if _, err := client.JobGet(ctx, jobID); !errors.Is(err, river.ErrNotFound) {
				t.Fatalf("job escaped transaction boundary: %v", err)
			}
		}
	}
	t.Run("commit executes via worker", func(t *testing.T) {
		if err := Smoke(ctx, db, client); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("uncommitted writes invisible and callback error rolls back both", func(t *testing.T) {
		id := "rollback-" + rand.Text()
		var jobID int64
		rejected := errors.New("reject transaction")
		err := db.Transaction(ctx, func(tx *gorm.DB, sqlTx *sql.Tx) error {
			if err := tx.Create(&DiagnosticRun{ID: id}).Error; err != nil {
				return err
			}
			inserted, err := client.InsertTx(ctx, sqlTx, DiagnosticArgs{RunID: id}, nil)
			if err != nil {
				return err
			}
			jobID = inserted.Job.ID
			assertAbsent(t, id, jobID) // Read through another connection, while the transaction is open.
			return rejected
		})
		if !errors.Is(err, rejected) {
			t.Fatalf("unexpected transaction result: %v", err)
		}
		assertAbsent(t, id, jobID)
	})
	t.Run("enqueue failure rolls back ORM write", func(t *testing.T) {
		id := "enqueue-error-" + rand.Text()
		var enqueueErr error
		err := db.Transaction(ctx, func(tx *gorm.DB, sqlTx *sql.Tx) error {
			if err := tx.Create(&DiagnosticRun{ID: id}).Error; err != nil {
				return err
			}
			_, enqueueErr = client.InsertTx(ctx, sqlTx, DiagnosticArgs{RunID: id}, &river.InsertOpts{Queue: "invalid queue!"})
			return enqueueErr
		})
		if enqueueErr == nil || !errors.Is(err, enqueueErr) {
			t.Fatalf("expected enqueue failure: %v", err)
		}
		assertAbsent(t, id, 0)
	})
	t.Run("ORM failure rolls back queued job", func(t *testing.T) {
		id := "orm-error-" + rand.Text()
		var jobID int64
		err := db.Transaction(ctx, func(tx *gorm.DB, sqlTx *sql.Tx) error {
			if err := tx.Create(&DiagnosticRun{ID: id}).Error; err != nil {
				return err
			}
			inserted, err := client.InsertTx(ctx, sqlTx, DiagnosticArgs{RunID: id}, nil)
			if err != nil {
				return err
			}
			jobID = inserted.Job.ID
			return tx.Create(&DiagnosticRun{ID: id}).Error // Duplicate primary key aborts the transaction.
		})
		if err == nil || jobID == 0 {
			t.Fatalf("expected ORM failure after enqueue: %v", err)
		}
		assertAbsent(t, id, jobID)
	})
	t.Run("panic rolls back both", func(t *testing.T) {
		id := "panic-" + rand.Text()
		var jobID int64
		panicValue := errors.New("callback panic")
		func() {
			defer func() {
				if recovered := recover(); recovered != panicValue {
					t.Fatalf("unexpected panic: %v", recovered)
				}
			}()
			err := db.Transaction(ctx, func(tx *gorm.DB, sqlTx *sql.Tx) error {
				if err := tx.Create(&DiagnosticRun{ID: id}).Error; err != nil {
					return err
				}
				inserted, err := client.InsertTx(ctx, sqlTx, DiagnosticArgs{RunID: id}, nil)
				if err != nil {
					return err
				}
				jobID = inserted.Job.ID
				panic(panicValue)
			})
			t.Fatalf("expected panic, got %v", err)
		}()
		assertAbsent(t, id, jobID)
	})
	t.Run("repeated completion preserves original timestamp", func(t *testing.T) {
		id := "retry-" + rand.Text()
		if err := db.ORM.WithContext(ctx).Create(&DiagnosticRun{ID: id}).Error; err != nil {
			t.Fatal(err)
		}
		worker := &diagnosticWorker{db: db.ORM}
		job := &river.Job[DiagnosticArgs]{Args: DiagnosticArgs{RunID: id}}
		if err := worker.Work(ctx, job); err != nil {
			t.Fatal(err)
		}
		var first, second DiagnosticRun
		if err := db.ORM.WithContext(ctx).Where(&DiagnosticRun{ID: id}).First(&first).Error; err != nil {
			t.Fatal(err)
		}
		if err := worker.Work(ctx, job); err != nil {
			t.Fatal(err)
		}
		if err := db.ORM.WithContext(ctx).Where(&DiagnosticRun{ID: id}).First(&second).Error; err != nil {
			t.Fatal(err)
		}
		if first.CreatedAt.IsZero() || first.CompletedAt == nil || second.CompletedAt == nil || !first.CompletedAt.Equal(*second.CompletedAt) {
			t.Fatal("invalid timestamps or completion time changed on retry")
		}
		if err := worker.Work(ctx, &river.Job[DiagnosticArgs]{Args: DiagnosticArgs{RunID: "missing-" + rand.Text()}}); err == nil {
			t.Fatal("missing business record accepted")
		}
	})
}

package jobs

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"fmt"
	"log/slog"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverdatabasesql"
	"github.com/riverqueue/river/rivertype"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/legacy"
)

// DiagnosticRun maps the existing Goose-managed table; no schema recreation.
type DiagnosticRun struct {
	ID          string     `gorm:"column:id;primaryKey"`
	CreatedAt   time.Time  `gorm:"column:created_at;autoCreateTime:false;default:CURRENT_TIMESTAMP"`
	CompletedAt *time.Time `gorm:"column:completed_at"`
}

func (DiagnosticRun) TableName() string { return "diagnostic_runs" }

type DiagnosticArgs struct {
	RunID string `json:"runId"`
}

func (DiagnosticArgs) Kind() string            { return "opengencanvas.diagnostic.v1" }
func (a DiagnosticArgs) KindAliases() []string { return legacy.JobKinds(a.Kind()) }

type diagnosticWorker struct {
	river.WorkerDefaults[DiagnosticArgs]
	db *gorm.DB
}

func (w *diagnosticWorker) Work(ctx context.Context, job *river.Job[DiagnosticArgs]) error {
	// Preserve the first completion time when River retries a previously applied job.
	result := w.db.WithContext(ctx).Model(&DiagnosticRun{}).
		Where(&DiagnosticRun{ID: job.Args.RunID}).
		Update("completed_at", gorm.Expr("COALESCE(completed_at, CURRENT_TIMESTAMP)"))
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return fmt.Errorf("diagnostic run not found")
	}
	return nil
}

func New(db *database.DB, logger *slog.Logger, register ...func(*river.Workers)) (*river.Client[*sql.Tx], error) {
	registrations := []Registration{}
	for _, add := range register {
		registrations = append(registrations, Registration{Queue: "images", Register: add})
	}
	return NewWithQueues(db, logger, registrations...)
}

type Registration struct {
	MaxWorkers int
	Queue      string
	Register   func(*river.Workers)
}

func NewWithQueues(db *database.DB, logger *slog.Logger, register ...Registration) (*river.Client[*sql.Tx], error) {
	queues := map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: 4}}
	for _, add := range register {
		n := add.MaxWorkers
		if n == 0 {
			n = 4
		}
		queues[add.Queue] = river.QueueConfig{MaxWorkers: n}
	}
	return NewClient(db, logger, queues, nil, register...)
}

// Register every kind even on an insert-only API and on workers that enqueue
// jobs for other queues. Only the selected queues are consumed by this process.
func NewClient(db *database.DB, logger *slog.Logger, queues map[string]river.QueueConfig,
	middleware []rivertype.Middleware, register ...Registration) (*river.Client[*sql.Tx], error) {
	workers := river.NewWorkers()
	river.AddWorker(workers, &diagnosticWorker{db: db.ORM})
	for _, add := range register {
		add.Register(workers)
	}
	return river.NewClient(riverdatabasesql.NewWithPgxListener(db.SQL, db.Listener), &river.Config{
		Logger: logger, Workers: workers, Queues: queues, Middleware: middleware,
	})
}

// Smoke requires a running worker. There is deliberately no public enqueue endpoint.
func Smoke(ctx context.Context, db *database.DB, client *river.Client[*sql.Tx]) error {
	idBytes := make([]byte, 16)
	if _, err := rand.Read(idBytes); err != nil {
		return err
	}
	id := hex.EncodeToString(idBytes)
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
		return nil
	})
	if err != nil {
		return err
	}
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return fmt.Errorf("diagnostic timed out; ensure API/worker is running: %w", ctx.Err())
		case <-ticker.C:
			job, err := client.JobGet(ctx, jobID)
			if err != nil {
				return err
			}
			if job.State == "discarded" || job.State == "cancelled" {
				return fmt.Errorf("diagnostic job ended in %s", job.State)
			}
			if job.State == "completed" {
				var run DiagnosticRun
				if err := db.ORM.WithContext(ctx).Where(&DiagnosticRun{ID: id}).First(&run).Error; err != nil {
					return err
				}
				if run.CompletedAt == nil {
					return fmt.Errorf("job completed without business result")
				}
				return nil
			}
		}
	}
}

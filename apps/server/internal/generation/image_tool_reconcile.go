package generation

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/legacy"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

var ErrToolLookup = errors.New("image_task_lookup_unavailable")

type imageReconcileArgs struct {
	TaskID string `json:"taskId"`
}

func (imageReconcileArgs) Kind() string            { return "opengencanvas.image.reconcile.v1" }
func (a imageReconcileArgs) KindAliases() []string { return legacy.JobKinds(a.Kind()) }

type imageReconcileWorker struct {
	river.WorkerDefaults[imageReconcileArgs]
	Service *Service
}

func (s *Service) RegisterReconcile(workers *river.Workers) {
	river.AddWorker(workers, &imageReconcileWorker{Service: s})
	river.AddWorker(workers, &mediaActionWorker{Service: s})
}
func (w *imageReconcileWorker) Timeout(*river.Job[imageReconcileArgs]) time.Duration {
	return 2 * time.Minute
}
func (w *imageReconcileWorker) Work(ctx context.Context, job *river.Job[imageReconcileArgs]) error {
	var task Task
	err := w.Service.DB.ORM.WithContext(ctx).First(&task, "id=?", job.Args.TaskID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return errors.New("generation_database_unavailable")
	}
	worker := Worker{Service: w.Service}
	return worker.reconcileImage(ctx, task, job.CreatedAt)
}

func (w *Worker) loadTask(ctx context.Context, job *river.Job[Args]) (Task, bool, error) {
	var task Task
	err := w.Service.DB.ORM.WithContext(ctx).First(&task, "id=?", job.Args.TaskID).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return task, true, nil
		}
		return task, true, errors.New("generation_database_unavailable")
	}
	return task, terminal(task.Status), nil
}

func toolTaskCanReconcile(task Task) bool {
	if task.ErrorCode == "generation_cancelled" {
		return false
	}
	eligible := task.Status == "uncertain" ||
		(task.Status == "failed" && task.Billing != nil && task.Billing.State == "uncertain")
	if task.Synchronous && len(task.EncryptedResult) == 0 {
		return false
	}
	return task.Source == ImageToolSource && task.Kind == "image" && eligible &&
		(task.UpstreamTaskID != "" || len(task.EncryptedResult) > 0)
}

func lockToolTask(tx *gorm.DB, scopeID, id string) (Task, error) {
	var task Task
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id=? AND scope_id=? AND source=?", id, scopeID, ImageToolSource).First(&task).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return Task{}, ErrNotFound
	}
	return task, err
}

// RequestToolReconcile resumes only GET polling or saved-output archival, never a generation POST.
func (s *Service) RequestToolReconcile(ctx context.Context, user, scopeID, id string) (Task, error) {
	if !validID(id) || scopeID == "" || s.Queue == nil {
		return Task{}, ErrInvalid
	}
	var out Task
	err := s.DB.Transaction(ctx, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		if _, err := scope.Resolve(tx, user, scopeID, scope.Write); err != nil {
			return err
		}
		task, err := lockToolTask(tx, scopeID, id)
		if err != nil {
			return err
		}
		rows, err := s.views(tx, user, []Task{task})
		if err != nil {
			return err
		}
		out = rows[0]
		if !terminal(task.Status) || task.Status == "succeeded" {
			return nil
		}
		if task.UpstreamTaskID == "" && len(task.EncryptedResult) == 0 {
			return ErrToolLookup
		}
		if !toolTaskCanReconcile(out) {
			return ErrConflict
		}
		status := s.reconcileResumeStatus(task)
		if err := tx.Model(&Task{}).Where("id=?", id).Updates(map[string]any{
			"status": status, "error_code": "", "completed_at": nil,
		}).Error; err != nil {
			return err
		}
		_, err = s.Queue.InsertTx(ctx, sqlTx, imageReconcileArgs{TaskID: id},
			&river.InsertOpts{Queue: "image-reconcile", MaxAttempts: 1000})
		if err != nil {
			return err
		}
		out.Status, out.ErrorCode, out.CompletedAt, out.CanReconcile = status, "", nil, false
		return nil
	})
	return out, err
}

func (s *Service) finishProviderFailure(
	ctx context.Context, task Task, conn models.RuntimeConnection, result apimart.Task,
) error {
	usage := result.Usage
	if result.Bill == nil {
		var err error
		usage, err = s.readMediaUsage(ctx, task, conn, &result)
		if err != nil {
			return err
		}
	}
	final, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return s.DB.ORM.WithContext(final).Transaction(func(tx *gorm.DB) error {
		var live Task
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&live, "id=?", task.ID).Error; e != nil {
			return e
		}
		if live.Status != "processing" || live.RouteAttempt != task.RouteAttempt {
			return nil
		}
		if live.BillingProtocol > 0 {
			id := "media:" + task.ID
			if e := credits.ObserveProviderFailureTx(tx, id, result.ErrorCode, usage, result.InputBilled); e != nil {
				return e
			}
			if models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) && result.Bill != nil &&
				result.Bill.Source == "apimart_request_log" &&
				result.Bill.RequestID == live.UpstreamTaskID && live.UpstreamTaskID != "" {
				if e := credits.ApplyProviderLogTx(tx, id, live.UpstreamTaskID, result.Bill, usage); e != nil {
					return e
				}
			} else if e := credits.RecordSupplierBillTx(tx, id, result.Bill); e != nil {
				return e
			}
		}
		return finishTaskStatus(tx, task.ID, "failed", result.ErrorCode)
	})
}

func (w *Worker) reconcileImage(ctx context.Context, task Task, requested time.Time) error {
	s := w.Service
	if task.Source != ImageToolSource || task.Kind != "image" || terminal(task.Status) {
		return nil
	}
	if time.Since(requested) > 20*time.Minute {
		return s.finish(ctx, task.ID, "uncertain", "generation_timeout")
	}
	var saved runtimeSnapshot
	if err := s.Models.OpenExecution(task.ID, task.EncryptedRuntime, &saved); err != nil {
		return s.finish(ctx, task.ID, "uncertain", "model_encryption_unavailable")
	}
	p := platform.Defaults()
	if saved.Policy != nil {
		p = *saved.Policy
	}
	ctx = s.Models.TrackUpstreamRequests(ctx, "media:"+task.ID, task.RouteAttempt)
	callCtx, cancel := context.WithTimeout(ctx, time.Duration(min(max(saved.RequestTimeoutSeconds, 1), 60))*time.Second)
	defer cancel()
	if task.Status == "saving" {
		if err := s.archiveImageOutputs(callCtx, task, saved, p); err != nil {
			if errors.Is(err, storage.ErrInvalid) || errors.Is(err, platform.ErrQuota) {
				return s.finish(ctx, task.ID, "failed", "invalid_image_outputs")
			}
			return river.JobSnooze(5 * time.Second)
		}
		return nil
	}
	if task.Status != "processing" || (task.UpstreamTaskID == "" && !s.hasSubmittedResult(task)) {
		return s.finish(ctx, task.ID, "uncertain", "image_task_lookup_unavailable")
	}
	result, err := s.pollProtocol(callCtx, task, saved)
	if err != nil {
		return s.finish(ctx, task.ID, "uncertain", errorCode(err))
	}
	if result.Status == "failed" || result.Status == "cancelled" {
		return s.finishProviderFailure(ctx, task, saved.connection(), result)
	}
	if result.Status != "completed" {
		return river.JobSnooze(3 * time.Second)
	}
	if err := s.recordMediaResult(ctx, task, saved.connection(), &result); err != nil {
		return err
	}
	if err := s.checkpointOutputs(ctx, task, result, saved, p); err != nil {
		if errors.Is(err, storage.ErrInvalid) || errors.Is(err, platform.ErrQuota) {
			return s.finish(ctx, task.ID, "failed", "invalid_image_outputs")
		}
		return err
	}
	return river.JobSnooze(time.Second)
}

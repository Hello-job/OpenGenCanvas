package generation

import (
	"context"
	"errors"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/legacy"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

const mediaActionWindow = 20 * time.Minute

type mediaActionArgs struct {
	ActionID string `json:"actionId"`
}

func (mediaActionArgs) Kind() string            { return "opengencanvas.media.action.v1" }
func (a mediaActionArgs) KindAliases() []string { return legacy.JobKinds(a.Kind()) }

type mediaActionWorker struct {
	river.WorkerDefaults[mediaActionArgs]
	Service *Service
}

func (w *mediaActionWorker) Timeout(*river.Job[mediaActionArgs]) time.Duration {
	return 2 * time.Minute
}

func (w *mediaActionWorker) Work(ctx context.Context, job *river.Job[mediaActionArgs]) error {
	s := w.Service
	db := s.DB.ORM.WithContext(ctx)
	var action MediaTaskAction
	if err := db.Take(&action, "id=?", job.Args.ActionID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}
	if !action.active() {
		return nil
	}
	var task Task
	if err := db.Take(&task, "id=?", action.TaskID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}
	if task.RouteAttempt != action.RouteAttempt {
		return resolveMediaAction(db, action, "failed", "generation_route_changed", false)
	}
	if task.Status == "succeeded" {
		return resolveMediaAction(db, action, "completed", "", action.Verified)
	}
	if time.Since(action.CreatedAt) > mediaActionWindow {
		return s.expireMediaAction(db, task, action)
	}
	var saved runtimeSnapshot
	if err := s.Models.OpenExecution(task.ID, task.EncryptedRuntime, &saved); err != nil {
		return resolveMediaAction(db, action, "uncertain", "model_encryption_unavailable", false)
	}
	policy := platform.Defaults()
	if saved.Policy != nil {
		policy = *saved.Policy
	}
	ctx = s.Models.TrackUpstreamRequests(ctx, "media:"+task.ID, task.RouteAttempt)
	callCtx, cancel := context.WithTimeout(ctx, time.Duration(min(max(saved.RequestTimeoutSeconds, 1), 60))*time.Second)
	defer cancel()
	if action.Operation == mediaCancel {
		return s.reconcileMediaCancel(ctx, callCtx, task, action, saved, policy)
	}
	if task.Kind == "audio" {
		return s.recoverAudio(ctx, callCtx, task, action, saved, policy)
	}
	return s.recoverVideo(ctx, callCtx, task, action, saved, policy)
}

func resolveMediaAction(tx *gorm.DB, action MediaTaskAction, status, code string, verified bool) error {
	return tx.Model(&action).Where("status IN ?", []string{"queued", "checking"}).
		Updates(map[string]any{"status": status, "code": code, "verified": verified}).Error
}

func (s *Service) expireMediaAction(db *gorm.DB, task Task, action MediaTaskAction) error {
	return db.Transaction(func(tx *gorm.DB) error {
		if action.Operation == mediaRecover && task.Status == "saving" {
			var live Task
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&live, "id=?", task.ID).Error; err != nil {
				return err
			}
			if live.Status == "succeeded" {
				return resolveMediaAction(tx, action, "completed", "", action.Verified)
			}
			if live.Status == "saving" {
				if e := finishTaskStatus(tx, task.ID, "uncertain", "media_recovery_timeout"); e != nil {
					return e
				}
			}
		}
		return resolveMediaAction(tx, action, "uncertain", "media_recovery_timeout", action.Verified)
	})
}

func (s *Service) reconcileMediaCancel(ctx, callCtx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, policy platform.Policy,
) error {
	db := s.DB.ORM.WithContext(ctx)
	switch task.Status {
	case "saving":
		return s.archiveAfterCancel(ctx, callCtx, task, action, saved, policy)
	case "processing":
	default:
		if task.Status == "failed" && task.ErrorCode == "generation_cancelled" {
			return resolveMediaAction(db, action, "confirmed", "", true)
		}
		return resolveMediaAction(db, action, "failed", task.ErrorCode, false)
	}
	if !cancellableProviderTask(task, saved) {
		return resolveMediaAction(db, action, "failed", "media_cancel_not_supported", false)
	}
	if !action.DispatchStarted {
		return s.dispatchMediaCancel(ctx, callCtx, task, action, saved, policy)
	}
	result, err := s.pollProtocol(callCtx, task, saved)
	if err != nil {
		return river.JobSnooze(5 * time.Second)
	}
	return s.applyMediaCancelPoll(ctx, task, action, saved, policy, result)
}

func (s *Service) dispatchMediaCancel(ctx, callCtx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, policy platform.Policy,
) error {
	db := s.DB.ORM.WithContext(ctx)
	native := saved.Protocol.NativeVideoCancellation(saved.Provider)
	if native && saved.Provider == "volcengine" {
		// Ark DELETE cancels a queued task but deletes the record of a terminal task.
		// Read the authoritative status immediately before attempting the mutation.
		result, err := s.pollProtocol(callCtx, task, saved)
		if err != nil {
			return river.JobSnooze(5 * time.Second)
		}
		if result.Status == "processing" {
			return resolveMediaAction(db, action, "failed", "media_cancel_not_supported", false)
		}
		if result.Status != "queued" {
			return s.applyMediaCancelPoll(ctx, task, action, saved, policy, result)
		}
	}
	claim := db.Model(&action).Where("status='queued' AND NOT dispatch_started").Where(
		"EXISTS (SELECT 1 FROM image_tasks WHERE id=? AND status='processing' AND route_attempt=?)",
		task.ID, action.RouteAttempt,
	).Updates(map[string]any{"status": "checking", "dispatch_started": true})
	if claim.Error != nil {
		return claim.Error
	}
	if claim.RowsAffected == 1 {
		// Once claimed, never send again, including after transport errors or a crash.
		if native {
			_ = s.Upstream.CancelNativeVideo(callCtx, saved.connection(), task.UpstreamTaskID)
		} else {
			_ = s.Upstream.CancelManifest(callCtx, saved.connection(), *saved.Protocol.Manifest, task.UpstreamTaskID)
		}
	}
	return river.JobSnooze(3 * time.Second)
}

func (s *Service) applyMediaCancelPoll(ctx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, policy platform.Policy, result apimart.Task,
) error {
	switch result.Status {
	case "cancelled", "failed":
		return s.recordCancellationOutcome(ctx, task, action, saved, result)
	case "completed":
		if task.Kind == "audio" {
			return s.checkpointManifestAudio(ctx, task, saved, result, policy)
		}
		return s.checkpointCompletedMedia(ctx, task, result, saved, policy)
	default:
		return river.JobSnooze(5 * time.Second)
	}
}

func (s *Service) recordCancellationOutcome(ctx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, result apimart.Task,
) error {
	db := s.DB.ORM.WithContext(ctx)
	if result.Status == "cancelled" {
		result.ErrorCode = "generation_cancelled"
	}
	if err := s.finishProviderFailure(ctx, task, saved.connection(), result); err != nil {
		return err
	}
	if result.Status == "cancelled" {
		var live Task
		if err := db.Select("status", "error_code").Take(&live, "id=?", task.ID).Error; err != nil {
			return err
		}
		if live.Status != "failed" || live.ErrorCode != "generation_cancelled" {
			return river.JobSnooze(time.Second)
		}
		return resolveMediaAction(db, action, "confirmed", "", true)
	}
	return resolveMediaAction(db, action, "failed", result.ErrorCode, true)
}

func (s *Service) archiveAfterCancel(ctx, callCtx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, policy platform.Policy,
) error {
	if task.Kind == "audio" {
		if err := s.saveAudio(callCtx, task); err != nil {
			return err
		}
		return river.JobSnooze(time.Second)
	}
	if task.Kind == "video" {
		if err := s.saveVideoOutput(ctx, callCtx, task, policy, true); err != nil {
			return err
		}
		return river.JobSnooze(time.Second)
	}
	if err := s.archiveImageOutputs(callCtx, task, saved, policy); err != nil {
		if errors.Is(err, storage.ErrInvalid) || errors.Is(err, platform.ErrQuota) {
			return s.finish(ctx, task.ID, "failed", "invalid_image_outputs")
		}
		return river.JobSnooze(5 * time.Second)
	}
	return resolveMediaAction(s.DB.ORM.WithContext(ctx), action, "completed", "", true)
}

func (s *Service) recoverVideo(ctx, callCtx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, policy platform.Policy,
) error {
	db := s.DB.ORM.WithContext(ctx)
	if task.Status == "saving" {
		if err := s.saveVideoOutput(ctx, callCtx, task, policy, action.Verified); err != nil {
			return err
		}
		// Re-read after archive so a failed storage validation can't report completion.
		return river.JobSnooze(time.Second)
	}
	if task.Kind != "video" || (task.Status != "failed" && task.Status != "uncertain") {
		return resolveMediaAction(db, action, "failed", "media_recovery_unavailable", false)
	}
	// A validation/size failure at archive requires an explicit new request.
	if action.DispatchStarted {
		return resolveMediaAction(db, action, "failed", task.ErrorCode, action.Verified)
	}
	if action.Status == "queued" {
		if err := db.Model(&action).Update("status", "checking").Error; err != nil {
			return err
		}
	}
	result, verified, err := s.lookupRecoveryVideo(callCtx, task, action, saved)
	if errors.Is(err, ErrConflict) {
		return resolveMediaAction(db, action, "failed", "media_recovery_unavailable", false)
	}
	if err != nil {
		return river.JobSnooze(5 * time.Second)
	}
	switch result.Status {
	case "processing":
		return river.JobSnooze(5 * time.Second)
	case "failed", "cancelled":
		return resolveMediaAction(db, action, "failed", result.ErrorCode, verified)
	case "completed":
		err := s.checkpointVideoRecovery(ctx, task, action, saved, policy, result, verified)
		if errors.Is(err, platform.ErrQuota) || errors.Is(err, ErrConflict) {
			return resolveMediaAction(db, action, "failed", "media_recovery_unavailable", verified)
		}
		if err != nil {
			return err
		}
		return river.JobSnooze(time.Second)
	default:
		return river.JobSnooze(5 * time.Second)
	}
}

func (s *Service) lookupRecoveryVideo(ctx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot,
) (apimart.Task, bool, error) {
	if len(action.EncryptedOverride) > 0 {
		var input mediaOverride
		if err := s.Models.OpenExecution(action.ID+":media-recovery", action.EncryptedOverride, &input); err != nil {
			return apimart.Task{}, false, err
		}
		if input.ResultURL != "" {
			return apimart.Task{Status: "completed", ImageURL: input.ResultURL}, false, nil
		}
		if input.UpstreamTaskID != "" {
			if err := checkRecoveredTaskID(s.DB.ORM.WithContext(ctx), task, input.UpstreamTaskID); err != nil {
				return apimart.Task{}, false, err
			}
			task.UpstreamTaskID = input.UpstreamTaskID
			result, err := s.pollProtocol(ctx, task, saved)
			return result, false, err
		}
	}
	var url string
	if len(task.EncryptedResult) > 0 && (task.RecoveryResultVerified == nil || *task.RecoveryResultVerified) &&
		s.Models.OpenExecution(task.ID+":result", task.EncryptedResult, &url) == nil {
		return apimart.Task{Status: "completed", ImageURL: url}, true, nil
	}
	if task.UpstreamTaskID != "" {
		if err := checkRecoveredTaskID(s.DB.ORM.WithContext(ctx), task, task.UpstreamTaskID); err != nil {
			return apimart.Task{}, false, err
		}
	}
	result, err := s.pollProtocol(ctx, task, saved)
	return result, true, err
}

func (s *Service) checkpointVideoRecovery(ctx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, policy platform.Policy, result apimart.Task, verified bool,
) error {
	encrypted, err := s.Models.SealExecution(task.ID+":result", result.ImageURL)
	if err != nil {
		return err
	}
	var usage []byte
	if verified {
		usage, err = s.readMediaUsage(ctx, task, saved.connection(), &result)
		if err != nil {
			return err
		}
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		available, err := platform.ChannelAvailable(tx, task.ConnectionID, saved.ConcurrencyLimit, "")
		if err != nil {
			return err
		}
		if !available {
			return river.JobSnooze(5 * time.Second)
		}
		if err := platform.LockUser(tx, task.UserID); err != nil {
			return err
		}
		if err := scope.LockResources(tx, task.ScopeID); err != nil {
			return err
		}
		var current Task
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&current, "id=?", task.ID).Error; err != nil {
			return err
		}
		if current.Status != task.Status || current.RouteAttempt != task.RouteAttempt {
			return ErrConflict
		}
		if err := platform.ReserveOutputs(
			tx, task.UserID, task.ID, policy.Resource, true, 1, task.ScopeID,
		); err != nil {
			return err
		}
		if err := recordVerifiedRecoveryTx(tx, task, result, verified, usage); err != nil {
			return err
		}
		checkpoint := map[string]any{
			"status": "saving", "progress": 95, "encrypted_result": encrypted,
			"recovery_result_verified": verified, "error_code": "", "completed_at": nil,
		}
		if err := tx.Model(&current).Updates(checkpoint).Error; err != nil {
			return err
		}
		return tx.Model(&action).Where("status='checking'").Updates(map[string]any{
			"verified": verified, "dispatch_started": true,
		}).Error
	})
}

func recordVerifiedRecoveryTx(tx *gorm.DB, task Task, result apimart.Task, verified bool, usage []byte) error {
	if !verified || task.BillingProtocol == 0 {
		return nil
	}
	id := "media:" + task.ID
	if err := credits.RecordSupplierBillTx(tx, id, result.Bill); err != nil {
		return err
	}
	return credits.AdvanceExecutionTx(tx, id, "succeeded", "", usage)
}

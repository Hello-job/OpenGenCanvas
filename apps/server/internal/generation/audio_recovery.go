package generation

import (
	"context"
	"errors"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

func (s *Service) canRecoverAudio(task Task) bool {
	if task.Kind != "audio" || task.Status != "failed" && task.Status != "uncertain" {
		return false
	}
	if _, ok := s.audioRecoveryCheckpoint(task); ok {
		return true
	}
	var saved runtimeSnapshot
	if task.UpstreamTaskID == "" || s.Models.OpenExecution(task.ID, task.EncryptedRuntime, &saved) != nil {
		return false
	}
	return audioCanPoll(saved, task.AudioMode)
}

func audioCanPoll(saved runtimeSnapshot, mode string) bool {
	if saved.Protocol == nil {
		return false
	}
	if m := saved.Protocol.Manifest; m != nil {
		return m.Poll != nil
	}
	return saved.Provider != "minimax" && (mode == "music" || mode == "soundEffect")
}

func (s *Service) audioRecoveryCheckpoint(task Task) (audioCheckpoint, bool) {
	var cp audioCheckpoint
	ok := len(task.EncryptedResult) > 0 &&
		s.Models.OpenExecution(task.ID+":result", task.EncryptedResult, &cp) == nil &&
		cp.Version == 1 && validRecoveryAudio(cp.Outputs, task.AudioMode)
	return cp, ok
}

func (s *Service) recoverAudio(ctx, callCtx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, policy platform.Policy,
) error {
	db := s.DB.ORM.WithContext(ctx)
	if task.Status == "saving" {
		if err := s.saveAudio(callCtx, task); err != nil {
			return err
		}
		return river.JobSnooze(time.Second)
	}
	if action.DispatchStarted || !s.canRecoverAudio(task) {
		return resolveMediaAction(db, action, "failed", "media_recovery_unavailable", action.Verified)
	}
	if action.Status == "queued" {
		if err := db.Model(&action).Update("status", "checking").Error; err != nil {
			return err
		}
	}
	cp, result, err := s.readAudioRecovery(callCtx, task, saved)
	if err != nil || result.Status != "completed" && result.Status != "failed" && result.Status != "cancelled" {
		return river.JobSnooze(result.PendingPollDelay(5 * time.Second))
	}
	if result.Status != "completed" || !validRecoveryAudio(cp.Outputs, task.AudioMode) {
		return resolveMediaAction(db, action, "failed", "media_recovery_unavailable", true)
	}
	if err := s.checkpointAudioRecovery(ctx, task, action, saved, policy, cp, result); err != nil {
		if errors.Is(err, platform.ErrQuota) || errors.Is(err, ErrConflict) {
			return resolveMediaAction(db, action, "failed", "media_recovery_unavailable", true)
		}
		return err
	}
	return river.JobSnooze(time.Second)
}

func validRecoveryAudio(items []audioCheckpointItem, mode string) bool {
	if len(items) == 0 || len(items) > 17 || mode == "tts" && len(items) != 1 {
		return false
	}
	for _, item := range items {
		if item.Stored == nil && item.URL == "" {
			return false
		}
	}
	return true
}

func (s *Service) readAudioRecovery(
	ctx context.Context, task Task, saved runtimeSnapshot,
) (audioCheckpoint, apimart.Task, error) {
	if cp, ok := s.audioRecoveryCheckpoint(task); ok {
		return cp, apimart.Task{Status: "completed"}, nil
	}
	cp := audioCheckpoint{Version: 1}
	if saved.Protocol.Manifest != nil {
		result, err := s.pollProtocol(ctx, task, saved)
		for _, o := range result.Outputs {
			cp.Outputs = append(cp.Outputs, audioCheckpointItem{URL: o.URL})
		}
		return cp, result, err
	}
	wire, err := s.Upstream.PollAudio(ctx, saved.connection(), task.UpstreamTaskID)
	wire.Accounting.Status = wire.Status
	for _, o := range wire.Outputs {
		cp.Outputs = append(cp.Outputs, audioCheckpointItem{URL: o.URL, Name: o.Name})
	}
	return cp, wire.Accounting, err
}

func (s *Service) checkpointAudioRecovery(ctx context.Context, task Task, action MediaTaskAction,
	saved runtimeSnapshot, policy platform.Policy, cp audioCheckpoint, result apimart.Task,
) error {
	sealed, err := s.Models.SealExecution(task.ID+":result", cp)
	if err != nil {
		return err
	}
	usage, err := s.readMediaUsage(ctx, task, saved.connection(), &result)
	if err != nil {
		return err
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
		if err := reserveRecoveredAudio(tx, task, policy, cp); err != nil {
			return err
		}
		if err := recordVerifiedRecoveryTx(tx, task, result, true, usage); err != nil {
			return err
		}
		if err := tx.Model(&current).Updates(map[string]any{
			"status": "saving", "progress": 95, "encrypted_result": sealed,
			"recovery_result_verified": true, "error_code": "", "completed_at": nil,
		}).Error; err != nil {
			return err
		}
		return tx.Model(&action).Where("status='checking'").
			Updates(map[string]any{"verified": true, "dispatch_started": true}).Error
	})
}

func reserveRecoveredAudio(tx *gorm.DB, task Task, policy platform.Policy, cp audioCheckpoint) error {
	// Retained results are already charged against storage. Validate existing
	// output positions before reserving only the missing objects.
	var existing []int
	err := tx.Model(&audioOutputRow{}).Where("task_id=?", task.ID).Pluck("output_index", &existing).Error
	if err != nil {
		return err
	}
	for _, i := range existing {
		if i < 0 || i >= len(cp.Outputs) {
			return storage.ErrInvalid
		}
	}
	if len(existing) == len(cp.Outputs) {
		return nil
	}
	return platform.ReserveSizedOutputs(tx, task.UserID, task.ID,
		policy.Resource, audioOutputBytes, len(cp.Outputs)-len(existing), task.ScopeID)
}

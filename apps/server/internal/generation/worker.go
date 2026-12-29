package generation

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/legacy"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

type Args struct {
	TaskID string `json:"taskId"`
}

func (Args) Kind() string            { return "opengencanvas.image.v1" }
func (a Args) KindAliases() []string { return legacy.JobKinds(a.Kind()) }

type Worker struct {
	river.WorkerDefaults[Args]
	Service *Service
}

func (w *Worker) Timeout(*river.Job[Args]) time.Duration { return 21 * time.Minute }
func (s *Service) Register(workers *river.Workers) {
	river.AddWorker(workers, &Worker{Service: s})
	river.AddWorker(workers, &VoiceWorker{Service: s})
}
func terminal(status string) bool {
	return status == "succeeded" || status == "failed" || status == "uncertain"
}
func (s *Service) update(ctx context.Context, id string, values map[string]any) error {
	return s.DB.ORM.WithContext(ctx).Model(&Task{}).Where("id = ? AND status NOT IN ?", id, []string{"succeeded", "failed", "uncertain"}).Updates(values).Error
}
func (s *Service) finish(ctx context.Context, id, status, code string) error {
	return s.finishTask(ctx, id, status, code, status, nil)
}

func (s *Service) finishTask(ctx context.Context, id, status, code, disposition string, bill *metering.Receipt) error {
	return s.finishCurrentTask(ctx, id, nil, status, code, disposition, bill)
}

// A recovery worker may have read a stale status before another worker
// committed a checkpoint or switched channels. Re-read that state on the next job.
func (s *Service) finishCurrentTask(ctx context.Context, id string, expected *Task,
	status, code, disposition string, bill *metering.Receipt) error {
	// Persist ambiguous POST outcomes even if the HTTP/worker context was cancelled.
	final, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return s.DB.ORM.WithContext(final).Transaction(func(tx *gorm.DB) error {
		var task Task
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&task, "id=?", id).Error; e != nil {
			return e
		}
		if terminal(task.Status) {
			return nil
		}
		if expected != nil && (task.RouteAttempt != expected.RouteAttempt || task.Status != expected.Status) {
			return river.JobSnooze(time.Second)
		}
		return finishLockedTask(tx, task, status, code, disposition, bill)
	})
}

func finishLockedTask(tx *gorm.DB, task Task, status, code, disposition string, bill *metering.Receipt) error {
	id := task.ID
	if task.BillingProtocol > 0 {
		if err := credits.RecordSupplierBillTx(tx, "media:"+id, bill); err != nil {
			return err
		}
		if err := credits.AdvanceExecutionTx(tx, "media:"+id, disposition, code, nil); err != nil {
			return err
		}
	}
	return finishTaskStatus(tx, id, status, code)
}
func finishTaskStatus(tx *gorm.DB, id, status, code string) error {
	if e := tx.Model(&Task{}).Where("id = ? AND status NOT IN ?", id, []string{"succeeded", "failed", "uncertain"}).Updates(map[string]any{"status": status, "error_code": code, "completed_at": time.Now().UTC()}).Error; e != nil {
		return e
	}
	return platform.Release(tx, id)
}
func errorCode(e error) string {
	var upstream *apimart.Error
	if errors.As(e, &upstream) {
		return upstream.Code
	}
	return "generation_unavailable"
}
func (w *Worker) Work(ctx context.Context, job *river.Job[Args]) error {
	s := w.Service
	task, handled, err := w.loadTask(ctx, job)
	if handled {
		return err
	}
	if task.Status == "processing" || task.Status == "saving" {
		action, err := latestMediaAction(s.DB.ORM.WithContext(ctx), task.ID)
		if err != nil {
			return err
		}
		if action.active() {
			return river.JobSnooze(3 * time.Second)
		}
	}
	var saved runtimeSnapshot
	if e := s.Models.OpenExecution(task.ID, task.EncryptedRuntime, &saved); e != nil {
		return s.finishCurrentTask(ctx, task.ID, &task, "failed", "model_encryption_unavailable", "failed", nil)
	}
	policy := platform.Defaults()
	if saved.Policy != nil {
		policy = *saved.Policy
	}
	timeout := policy.Task.ImageTimeoutMinutes
	if task.Kind == "video" {
		timeout = policy.Task.VideoTimeoutMinutes
	}
	if task.Kind == "audio" {
		timeout = 20
	}
	if (task.StartedAt == nil && time.Since(task.CreatedAt) > time.Duration(policy.Task.QueueTimeoutMinutes)*time.Minute) || (task.StartedAt != nil && time.Since(*task.StartedAt) > time.Duration(timeout)*time.Minute) {
		status := "uncertain"
		if task.Status == "queued" {
			status = "failed"
		}
		return s.finishCurrentTask(ctx, task.ID, &task, status, "generation_timeout", status, nil)
	}
	conn := saved.connection()
	ctx = s.Models.TrackUpstreamRequests(ctx, "media:"+task.ID, task.RouteAttempt)
	callCtx, cancel := context.WithTimeout(ctx, time.Duration(conn.RequestTimeoutSeconds)*time.Second)
	defer cancel()
	if isBinaryManifestAudio(task, saved) {
		return s.resumeManifestBinary(ctx, callCtx, task, saved, policy)
	}
	switch task.Status {
	case "queued":
		if e := platform.CheckRoute(s.DB.ORM.WithContext(ctx), task.ConnectionID,
			channelModelID(task, saved), policy.Request); errors.Is(e, platform.ErrCircuit) {
			if len(saved.Alternatives) > 0 {
				return s.skipUnavailable(ctx, task, saved)
			}
			return river.JobSnooze(3 * time.Second)
		} else if e != nil {
			return e
		}
		claimed, e := s.claim(ctx, task, saved)
		if e != nil {
			return errors.New("generation_database_unavailable")
		}
		if !claimed {
			if len(saved.Alternatives) > 0 {
				return s.changeRoute(ctx, task, saved, "channel_busy", nil, true)
			}
			return river.JobSnooze(3 * time.Second)
		}
		var params map[string]any
		var inputIDs []string
		if json.Unmarshal([]byte(task.ParametersJSON), &params) != nil || json.Unmarshal([]byte(task.InputAssetsJSON), &inputIDs) != nil {
			return s.finish(ctx, task.ID, "failed", "invalid_image_generation")
		}
		if task.Kind == "audio" && (saved.Protocol == nil || saved.Protocol.Manifest == nil) {
			return s.submitAudio(ctx, callCtx, task, saved, policy, params)
		}
		if task.Synchronous {
			return s.submitGatewayImage(ctx, callCtx, task, saved, policy, params, inputIDs)
		}
		var upstreamID, gatewayRequestID string
		var submitted []byte
		if task.Source == DigitalHumanSource {
			input, err := s.avatarInput(ctx, task, inputIDs, params)
			if err != nil {
				return s.finish(ctx, task.ID, "failed", "invalid_media_asset")
			}
			if e = s.markBilling(ctx, task, "sent", ""); e != nil {
				return e
			}
			upstreamID, e = s.Upstream.SubmitViduAvatar(callCtx, conn, input)
		} else if saved.Protocol != nil {
			id, sealed, gatewayID, code, err := s.submitProtocol(ctx, callCtx, task, saved, inputIDs, params)
			if code != "" && err != nil {
				return err
			}
			if code != "" {
				return s.finish(ctx, task.ID, "failed", code)
			}
			upstreamID, submitted, gatewayRequestID, e = id, sealed, gatewayID, err
		} else {
			// Jobs accepted before the template expansion retain the original wire contract.
			ratio, ratioOK := params["ratio"].(string)
			resolution, resolutionOK := params["resolution"].(string)
			if !ratioOK || !resolutionOK {
				return s.finish(ctx, task.ID, "failed", "invalid_image_generation")
			}
			input := apimart.ImageInput{Model: task.UpstreamModel, Prompt: frozenImagePrompt(task, saved),
				Size: ratio, Resolution: resolution, N: 1}
			for _, id := range inputIDs {
				data, mime, code := s.referencePixels(ctx, task, id)
				if code != "" {
					return s.finish(ctx, task.ID, "failed", code)
				}
				input.Images = append(input.Images, "data:"+mime+";base64,"+base64.StdEncoding.EncodeToString(data))
			}
			if task.Kind == "video" {
				duration, ok := params["duration"].(float64)
				audio, audioOK := params["audio"].(bool)
				if !ok || !audioOK {
					return s.finish(ctx, task.ID, "failed", "invalid_video_generation")
				}
				if e = s.markBilling(ctx, task, "sent", ""); e != nil {
					return e
				}
				upstreamID, e = s.Upstream.SubmitVideo(callCtx, conn, apimart.VideoInput{Model: task.UpstreamModel, Prompt: task.Prompt, AspectRatio: ratio, Resolution: strings.ToLower(resolution), Duration: int(duration), Audio: audio})
			} else {
				if e = s.markBilling(ctx, task, "sent", ""); e != nil {
					return e
				}
				upstreamID, e = s.Upstream.Submit(callCtx, conn, input)
			}
		}
		s.recordMediaHealth(ctx, task, saved, policy.Request, e)
		if e != nil {
			return s.finishSubmissionError(ctx, task, e)
		}
		// A crash before this commit is intentionally uncertain, never automatically POSTed again.
		checkpoint := map[string]any{"upstream_task_id": upstreamID, "status": "processing", "progress": 1}
		if gatewayRequestID != "" && task.NewAPIReceipts {
			checkpoint["gateway_request_id"] = gatewayRequestID
		}
		if submitted != nil {
			checkpoint["encrypted_result"] = submitted
		}
		if e = s.update(ctx, task.ID, checkpoint); e != nil {
			return errors.New("generation_database_unavailable")
		}
		return river.JobSnooze(3 * time.Second)
	case "submitting":
		if task.Kind == "audio" && task.AudioMode == "tts" &&
			(saved.Protocol == nil || saved.Protocol.Manifest == nil) {
			return s.recoverSpeech(ctx, callCtx, task, policy)
		}
		return s.finishCurrentTask(ctx, task.ID, &task, "uncertain", "submission_unconfirmed", "uncertain", nil)
	case "processing":
		return s.pollMedia(ctx, callCtx, task, saved, policy, timeout)
	case "saving":
		if task.Kind == "audio" {
			return s.saveAudio(callCtx, task)
		}
		if task.Kind == "image" {
			if err := s.archiveImageOutputs(callCtx, task, saved, policy); err != nil {
				if errors.Is(err, storage.ErrInvalid) {
					return s.finish(ctx, task.ID, "failed", "invalid_image_outputs")
				}
				if errors.Is(err, platform.ErrQuota) {
					return s.finish(ctx, task.ID, "failed", "generated_resource_too_large")
				}
				return river.JobSnooze(5 * time.Second)
			}
			return nil
		}
		return s.saveVideoOutput(ctx, callCtx, task, policy, true)
	default:
		return s.finish(ctx, task.ID, "failed", "generation_unavailable")
	}
}

func (s *Service) pollMedia(ctx, callCtx context.Context, task Task, saved runtimeSnapshot,
	policy platform.Policy, timeout int,
) error {
	if task.Kind == "audio" && (saved.Protocol == nil || saved.Protocol.Manifest == nil) {
		return s.pollAudio(ctx, callCtx, task, saved, policy)
	}
	result, e := s.pollProtocol(callCtx, task, saved)
	if e != nil {
		if errorCode(e) == "upstream_invalid_outputs" {
			code := "invalid_image_outputs"
			if task.Kind == "audio" {
				code = "invalid_audio_outputs"
			}
			return s.finishTask(ctx, task.ID, "failed", code, "failed", result.Bill)
		}
		if errorCode(e) == "outbound_address_blocked" {
			return s.finish(ctx, task.ID, "uncertain", errorCode(e))
		}
		return river.JobSnooze(5 * time.Second)
	}
	if result.Status == "failed" || result.Status == "cancelled" {
		return s.finishProviderFailure(ctx, task, saved.connection(), result)
	}
	if result.Status != "completed" {
		if e = s.update(ctx, task.ID, map[string]any{"progress": max(task.Progress, result.Progress)}); e != nil {
			return errors.New("generation_database_unavailable")
		}
		delay := result.PendingPollDelay(3 * time.Second)
		if task.StartedAt != nil {
			deadline := task.StartedAt.Add(time.Duration(timeout) * time.Minute)
			delay = min(delay, max(time.Second, time.Until(deadline)))
		}
		return river.JobSnooze(delay)
	}
	if task.Kind == "audio" {
		return s.checkpointManifestAudio(ctx, task, saved, result, policy)
	}
	return s.checkpointCompletedMedia(ctx, task, result, saved, policy)
}

func (s *Service) checkpointCompletedMedia(ctx context.Context, task Task, result apimart.Task,
	saved runtimeSnapshot, policy platform.Policy,
) error {
	if e := s.recordMediaResult(ctx, task, saved.connection(), &result); e != nil {
		return e
	}
	if task.Kind == "image" {
		if err := s.checkpointOutputs(ctx, task, result, saved, policy); err != nil {
			if errors.Is(err, storage.ErrInvalid) {
				return s.finish(ctx, task.ID, "failed", "invalid_image_outputs")
			}
			if errors.Is(err, platform.ErrQuota) {
				return s.finish(ctx, task.ID, "failed", "resource_quota_exceeded")
			}
			return errors.New("generation_database_unavailable")
		}
		return river.JobSnooze(time.Second)
	}
	encrypted, e := s.Models.SealExecution(task.ID+":result", result.ImageURL)
	if e != nil {
		return s.finish(ctx, task.ID, "failed", "model_encryption_unavailable")
	}
	checkpoint := map[string]any{"status": "saving", "progress": max(task.Progress, 95), "encrypted_result": encrypted}
	if e := s.update(ctx, task.ID, checkpoint); e != nil {
		return errors.New("generation_database_unavailable")
	}
	return river.JobSnooze(time.Second)
}

func (s *Service) saveVideoOutput(ctx, callCtx context.Context, task Task, policy platform.Policy, settle bool) error {
	var raw string
	if err := s.Models.OpenExecution(task.ID+":result", task.EncryptedResult, &raw); err != nil {
		return s.finish(ctx, task.ID, "failed", "model_encryption_unavailable")
	}
	data, err := s.Upstream.DownloadVideo(callCtx, raw)
	if err != nil {
		return river.JobSnooze(5 * time.Second)
	}
	if len(data) > policy.Resource.GeneratedVideoMB*1024*1024 {
		return s.finish(ctx, task.ID, "failed", "generated_resource_too_large")
	}
	object, err := s.Storage.PutObject(ctx, task.StorageProfileID, task.ID, data, true)
	if errors.Is(err, storage.ErrInvalid) {
		return s.finish(ctx, task.ID, "failed", "invalid_image_asset")
	}
	if err != nil {
		return river.JobSnooze(5 * time.Second)
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return completeVideoArchiveTx(tx, task, object, settle)
	})
	if err != nil {
		return errors.New("generation_database_unavailable")
	}
	return nil
}

func completeVideoArchiveTx(tx *gorm.DB, task Task, object storage.Object, settle bool) error {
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
	if current.Status != "saving" || current.RouteAttempt != task.RouteAttempt {
		return nil
	}
	asset := Asset{
		ScopeID: task.ScopeID, StorageProfileID: object.ProfileID, ID: task.ID, TaskID: task.ID,
		UserID: task.UserID, StorageBackend: object.Backend, StorageKey: object.Key,
		ContentType: object.MIME, ByteSize: object.Size, Width: object.Width, Height: object.Height,
	}
	if err := insertGenerationAsset(tx, asset, "video", object.DurationMS); err != nil {
		return err
	}
	if err := platform.Release(tx, task.ID); err != nil {
		return err
	}
	if settle && task.BillingProtocol > 0 {
		if err := credits.AdvanceExecutionTx(tx, "media:"+task.ID, "settled", "media_archived", nil); err != nil {
			return err
		}
	}
	return tx.Model(&current).Updates(map[string]any{
		"status": "succeeded", "progress": 100, "completed_at": time.Now().UTC(), "error_code": "",
	}).Error
}

func (s *Service) claim(ctx context.Context, task Task, saved runtimeSnapshot) (bool, error) {
	claimed := false
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		ok, err := platform.ChannelAvailable(tx, task.ConnectionID, saved.connection().ConcurrencyLimit, "")
		if err != nil || !ok {
			return err
		}
		now := time.Now().UTC()
		r := tx.Model(&Task{}).Where("id = ? AND status = 'queued' AND route_attempt=?", task.ID, task.RouteAttempt).
			Updates(map[string]any{"status": "submitting", "started_at": gorm.Expr("COALESCE(started_at,?)", now)})
		claimed = r.RowsAffected == 1
		if r.Error != nil || !claimed {
			return r.Error
		}
		attempt := mediaAttempt(task, saved.Route)
		attempt.Status, attempt.QueuedAt = "submitting", &task.UpdatedAt
		return tx.Create(&attempt).Error
	})
	return claimed, e
}

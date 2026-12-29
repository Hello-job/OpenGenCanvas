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
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

const audioOutputBytes int64 = 32 * 1024 * 1024

type AudioOutput struct {
	ID    string `json:"id"`
	Index int    `json:"index"`
	Name  string `json:"name"`
	Asset Asset  `json:"asset"`
}
type audioOutputRow struct {
	TaskID      string `gorm:"primaryKey"`
	OutputIndex int    `gorm:"primaryKey"`
	AssetID     string
	Name        string
}

func (audioOutputRow) TableName() string { return "audio_task_outputs" }

type audioCheckpointItem struct {
	URL    string
	Name   string
	Stored *storage.Object
}
type audioCheckpoint struct {
	Version int
	Outputs []audioCheckpointItem
}

func (s *Service) audioOutputs(tx *gorm.DB, ids []string) (map[string][]AudioOutput, error) {
	result := map[string][]AudioOutput{}
	if len(ids) == 0 {
		return result, nil
	}
	var rows []audioOutputRow
	var assets []Asset
	if err := tx.Table("audio_task_outputs AS o").Select("o.*").Joins("JOIN image_tasks t ON t.id=o.task_id").Where("o.task_id IN ?", ids).Order("o.task_id,o.output_index").Scan(&rows).Error; err != nil {
		return nil, err
	}
	if err := tx.Table("audio_assets").Where("task_id IN ?", ids).Find(&assets).Error; err != nil {
		return nil, err
	}
	byID := map[string]Asset{}
	for _, a := range assets {
		a.URL = "/api/v1/audio-assets/" + a.ID
		byID[a.ID] = a
	}
	for _, row := range rows {
		a, ok := byID[row.AssetID]
		if !ok {
			return nil, ErrInvalid
		}
		result[row.TaskID] = append(result[row.TaskID], AudioOutput{ID: a.ID, Index: row.OutputIndex, Name: row.Name, Asset: a})
	}
	return result, nil
}
func (s *Service) submitAudio(ctx, callCtx context.Context, task Task, saved runtimeSnapshot, p platform.Policy, params map[string]any) error {
	if saved.Protocol == nil || saved.Protocol.AudioMode != task.AudioMode {
		return s.finish(ctx, task.ID, "failed", "invalid_audio_generation")
	}
	var upstreamID string
	var data []byte
	var err error
	if saved.Provider == "minimax" {
		if saved.Protocol.Path != "/t2a_v2" || task.AudioMode != "tts" || saved.VoiceKey == "" {
			return s.finish(ctx, task.ID, "failed", "invalid_audio_generation")
		}
		if err = s.markBilling(ctx, task, "sent", ""); err != nil {
			return err
		}
		data, err = s.Upstream.MiniMaxSpeech(
			callCtx, saved.connection(), task.UpstreamModel, task.Prompt, saved.VoiceKey, params)
	} else {
		if err = s.markBilling(ctx, task, "sent", ""); err != nil {
			return err
		}
		upstreamID, data, err = s.Upstream.SubmitAudio(callCtx, saved.connection(), task.UpstreamModel, task.Prompt, params, *saved.Protocol)
	}
	s.recordMediaHealth(ctx, task, saved, p.Request, err)
	if err != nil {
		return s.finishSubmissionError(ctx, task, err)
	}
	if task.AudioMode != "tts" {
		if err = s.update(ctx, task.ID, map[string]any{"upstream_task_id": upstreamID, "status": "processing", "progress": 1}); err != nil {
			return errors.New("generation_database_unavailable")
		}
		return river.JobSnooze(3 * time.Second)
	}
	if e := s.markBilling(ctx, task, "succeeded", ""); e != nil {
		return e
	}
	return s.storeSpeech(ctx, callCtx, task, data, p)
}

func (s *Service) recoverSpeech(ctx, callCtx context.Context, task Task, p platform.Policy) error {
	data, err := s.Storage.ReadObject(callCtx, task.StorageProfileID, task.ID)
	if err != nil {
		return s.finishCurrentTask(ctx, task.ID, &task, "uncertain", "submission_unconfirmed", "uncertain", nil)
	}
	return s.storeSpeech(ctx, callCtx, task, data, p)
}

func (s *Service) storeSpeech(ctx, callCtx context.Context, task Task, data []byte, p platform.Policy) error {
	info, err := storage.InspectAudio(data)
	if err != nil || (info.MIME != "audio/wav" && info.MIME != "audio/mpeg") {
		return s.finish(ctx, task.ID, "failed", "invalid_audio_outputs")
	}
	// Binary speech cannot be fetched again without billing. Store its bytes before
	// checkpointing saving; a lost commit stays uncertain and never resends the POST.
	object, err := s.Storage.PutAudioObject(callCtx, task.StorageProfileID, task.ID, data)
	if err != nil {
		return s.finish(ctx, task.ID, "uncertain", "audio_archive_unconfirmed")
	}
	return s.checkpointAudio(ctx, task, []audioCheckpointItem{{Stored: &object}}, p)
}
func (s *Service) checkpointAudio(ctx context.Context, task Task, outputs []audioCheckpointItem, p platform.Policy) error {
	if len(outputs) == 0 || len(outputs) > 17 {
		return storage.ErrInvalid
	}
	sealed, err := s.Models.SealExecution(task.ID+":result", audioCheckpoint{Version: 1, Outputs: outputs})
	if err != nil {
		return err
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, task.UserID); e != nil {
			return e
		}
		if err := scope.LockResources(tx, task.ScopeID); err != nil {
			return err
		}
		var current Task
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, "id=?", task.ID).Error; e != nil {
			return e
		}
		if current.Status != "submitting" && current.Status != "processing" {
			return nil
		}
		if e := platform.Release(tx, task.ID); e != nil {
			return e
		}
		if e := platform.ReserveSizedOutputs(tx, task.UserID, task.ID, p.Resource, audioOutputBytes, len(outputs), task.ScopeID); e != nil {
			return e
		}
		return tx.Model(&Task{}).Where("id=?", task.ID).Updates(map[string]any{"status": "saving", "progress": 95, "encrypted_result": sealed, "error_code": ""}).Error
	})
	if err != nil {
		return errors.New("generation_database_unavailable")
	}
	return river.JobSnooze(time.Second)
}
func (s *Service) pollAudio(ctx, callCtx context.Context, task Task, saved runtimeSnapshot, p platform.Policy) error {
	result, err := s.Upstream.PollAudio(callCtx, saved.connection(), task.UpstreamTaskID)
	if err != nil {
		if errorCode(err) == "upstream_invalid_outputs" {
			return s.finish(ctx, task.ID, "failed", "invalid_audio_outputs")
		}
		return river.JobSnooze(5 * time.Second)
	}
	if result.Status == "failed" || result.Status == "cancelled" {
		result.Accounting.ErrorCode = "upstream_audio_failed"
		return s.finishProviderFailure(ctx, task, saved.connection(), result.Accounting)
	}
	if result.Status != "completed" {
		code := ""
		if result.Status == "unknown" {
			code = "upstream_task_unknown"
		}
		if err = s.update(ctx, task.ID, map[string]any{"progress": max(task.Progress, min(result.Progress, 94)), "error_code": code}); err != nil {
			return errors.New("generation_database_unavailable")
		}
		return river.JobSnooze(5 * time.Second)
	}
	if e := s.recordMediaResult(ctx, task, saved.connection(), &result.Accounting); e != nil {
		return e
	}
	outputs := make([]audioCheckpointItem, len(result.Outputs))
	for i, o := range result.Outputs {
		outputs[i] = audioCheckpointItem{URL: o.URL, Name: o.Name}
	}
	return s.checkpointAudio(ctx, task, outputs, p)
}
func (s *Service) checkpointManifestAudio(ctx context.Context, task Task, saved runtimeSnapshot,
	result apimart.Task, p platform.Policy) error {
	if len(result.Outputs) == 0 || len(result.Outputs) > 17 || task.AudioMode == "tts" && len(result.Outputs) != 1 {
		return s.finishTask(ctx, task.ID, "failed", "invalid_audio_outputs", "failed", result.Bill)
	}
	outputs := make([]audioCheckpointItem, len(result.Outputs))
	for i, o := range result.Outputs {
		if o.URL == "" {
			return s.finishTask(ctx, task.ID, "failed", "invalid_audio_outputs", "failed", result.Bill)
		}
		outputs[i] = audioCheckpointItem{URL: o.URL}
	}
	if err := s.recordMediaResult(ctx, task, saved.connection(), &result); err != nil {
		return err
	}
	return s.checkpointAudio(ctx, task, outputs, p)
}

func (s *Service) saveAudio(ctx context.Context, task Task) error {
	err := s.archiveAudio(ctx, task)
	if errors.Is(err, storage.ErrInvalid) || errorCode(err) == "upstream_invalid_outputs" {
		return s.finish(ctx, task.ID, "failed", "invalid_audio_outputs")
	}
	if err != nil {
		return river.JobSnooze(5 * time.Second)
	}
	return nil
}
func (s *Service) archiveAudio(ctx context.Context, task Task) error {
	var cp audioCheckpoint
	if err := s.Models.OpenExecution(task.ID+":result", task.EncryptedResult, &cp); err != nil {
		return err
	}
	if cp.Version != 1 || len(cp.Outputs) == 0 || len(cp.Outputs) > 17 {
		return storage.ErrInvalid
	}
	tx := s.DB.ORM.WithContext(ctx)
	for i, item := range cp.Outputs {
		exists, err := audioOutputExists(tx, task.ID, i)
		if err != nil {
			return err
		}
		if exists {
			continue
		}
		object, err := s.archiveAudioObject(ctx, task, i, item)
		if err != nil {
			return err
		}
		if err := tx.Transaction(func(tx *gorm.DB) error {
			return recordArchivedAudioOutput(tx, task, i, item.Name, object)
		}); err != nil {
			return err
		}
	}
	return tx.Transaction(func(tx *gorm.DB) error {
		return finishAudioArchive(tx, task, len(cp.Outputs))
	})
}

func audioOutputExists(tx *gorm.DB, task string, index int) (bool, error) {
	var count int64
	err := tx.Model(&audioOutputRow{}).Where("task_id=? AND output_index=?", task, index).Count(&count).Error
	return count > 0, err
}

func (s *Service) archiveAudioObject(
	ctx context.Context, task Task, index int, item audioCheckpointItem,
) (storage.Object, error) {
	if item.Stored != nil {
		return *item.Stored, nil
	}
	data, err := s.Upstream.DownloadAudio(ctx, item.URL)
	if err != nil {
		return storage.Object{}, err
	}
	info, err := storage.InspectAudio(data)
	if err != nil || info.MIME != "audio/mpeg" && (task.AudioMode != "tts" || info.MIME != "audio/wav") {
		return storage.Object{}, storage.ErrInvalid
	}
	return s.Storage.PutAudioObject(ctx, task.StorageProfileID, outputID(task.ID, index), data)
}

func lockSavingAudio(tx *gorm.DB, task Task) (bool, error) {
	if err := platform.LockUser(tx, task.UserID); err != nil {
		return false, err
	}
	if err := scope.LockResources(tx, task.ScopeID); err != nil {
		return false, err
	}
	var current Task
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&current, "id=?", task.ID).Error
	return current.Status == "saving", err
}

func recordArchivedAudioOutput(tx *gorm.DB, task Task, index int, name string, object storage.Object) error {
	saving, err := lockSavingAudio(tx, task)
	if err != nil || !saving {
		return err
	}
	exists, err := audioOutputExists(tx, task.ID, index)
	if err != nil || exists {
		return err
	}
	id := outputID(task.ID, index)
	asset := Asset{ScopeID: task.ScopeID, ID: id, TaskID: task.ID, UserID: task.UserID,
		StorageProfileID: object.ProfileID, StorageBackend: object.Backend, StorageKey: object.Key,
		ContentType: object.MIME, ByteSize: object.Size}
	if err := tx.Table("audio_assets").Create(&asset).Error; err != nil {
		return err
	}
	if object.DurationMS > 0 {
		if err := tx.Table("audio_assets").Where("id=? AND scope_id=?", id, task.ScopeID).
			UpdateColumn("duration_ms", object.DurationMS).Error; err != nil {
			return err
		}
	}
	row := audioOutputRow{TaskID: task.ID, OutputIndex: index, AssetID: id, Name: name}
	if err := tx.Create(&row).Error; err != nil {
		return err
	}
	return tx.Model(&platform.Reservation{}).Where("task_id=? AND asset_count>0", task.ID).Updates(map[string]any{
		"asset_count": gorm.Expr("asset_count-1"), "byte_size": gorm.Expr("GREATEST(1,byte_size-?)", audioOutputBytes),
	}).Error
}

func finishAudioArchive(tx *gorm.DB, task Task, expected int) error {
	saving, err := lockSavingAudio(tx, task)
	if err != nil || !saving {
		return err
	}
	var count int64
	if err := tx.Model(&audioOutputRow{}).Where("task_id=?", task.ID).Count(&count).Error; err != nil {
		return err
	}
	if count != int64(expected) {
		return errors.New("incomplete_audio_outputs")
	}
	if err := platform.Release(tx, task.ID); err != nil {
		return err
	}
	if task.VoiceID != nil {
		err := tx.Model(&Voice{}).Where("id=? AND user_id=? AND first_used_at IS NULL", *task.VoiceID, task.UserID).
			Update("first_used_at", time.Now().UTC()).Error
		if err != nil {
			return err
		}
	}
	if task.BillingProtocol > 0 {
		if err := credits.AdvanceExecutionTx(tx, "media:"+task.ID, "settled", "media_archived", nil); err != nil {
			return err
		}
	}
	return tx.Model(&Task{}).Where("id=? AND status='saving'", task.ID).Updates(map[string]any{
		"status": "succeeded", "progress": 100, "completed_at": time.Now().UTC(), "error_code": "",
	}).Error
}

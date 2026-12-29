package generation

import (
	"context"
	"errors"
	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/legacy"
	"opengencanvas.local/server/internal/platform"
	"time"
)

type VoiceArgs struct {
	VoiceID string `json:"voiceId"`
}

func (VoiceArgs) Kind() string            { return "opengencanvas.voice-clone.v1" }
func (a VoiceArgs) KindAliases() []string { return legacy.JobKinds(a.Kind()) }

type VoiceWorker struct {
	river.WorkerDefaults[VoiceArgs]
	Service *Service
}

func (w *VoiceWorker) Timeout(*river.Job[VoiceArgs]) time.Duration { return 11 * time.Minute }
func (s *Service) finishVoice(ctx context.Context, id, status, code string) error {
	return s.finishVoiceDisposition(ctx, id, status, code, false)
}
func (s *Service) finishVoiceDisposition(ctx context.Context, id, status, code string, rejected bool) error {
	final, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return s.DB.ORM.WithContext(final).Transaction(func(tx *gorm.DB) error {
		var voice Voice
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&voice, "id=?", id).Error; e != nil {
			return e
		}
		if voice.BillingProtocol > 0 {
			outcome := "failed"
			if status == "ready" {
				outcome = "settled"
			} else if status == "uncertain" {
				outcome = "uncertain"
			} else if rejected {
				outcome = "rejected"
			}
			if e := credits.AdvanceExecutionTx(tx, "voice:"+id, outcome, code, nil); e != nil {
				return e
			}
		}
		return tx.Model(&Voice{}).Where("id=? AND status IN ?", id, []string{"queued", "uploading", "cloning"}).Updates(map[string]any{"status": status, "error_code": code, "updated_at": time.Now().UTC()}).Error
	})
}
func (w *VoiceWorker) Work(ctx context.Context, job *river.Job[VoiceArgs]) error {
	s := w.Service
	var v Voice
	if e := s.DB.ORM.WithContext(ctx).First(&v, "id=?", job.Args.VoiceID).Error; e != nil {
		if errors.Is(e, gorm.ErrRecordNotFound) {
			return nil
		}
		return errors.New("generation_database_unavailable")
	}
	if v.Status == "ready" || v.Status == "failed" || v.Status == "uncertain" {
		return nil
	}
	// get_voice excludes inactive clones. It cannot prove a lost clone response; never resend.
	if v.Status == "cloning" {
		return s.finishVoice(ctx, v.ID, "uncertain", "submission_unconfirmed")
	}
	var saved runtimeSnapshot
	if e := s.Models.OpenExecution("voice:"+v.ID, v.EncryptedRuntime, &saved); e != nil {
		return s.finishVoice(ctx, v.ID, "failed", "model_encryption_unavailable")
	}
	p := platform.Defaults()
	if saved.Policy != nil {
		p = *saved.Policy
	}
	if time.Since(v.CreatedAt) > time.Duration(p.Task.QueueTimeoutMinutes)*time.Minute {
		return s.finishVoice(ctx, v.ID, "failed", "generation_timeout")
	}
	if v.DeletedAt != nil {
		return s.finishVoice(ctx, v.ID, "failed", "audio_voice_removed")
	}
	callCtx, cancel := context.WithTimeout(ctx, time.Duration(saved.RequestTimeoutSeconds)*time.Second)
	defer cancel()
	if e := platform.CheckCircuit(s.DB.ORM.WithContext(ctx), v.ConnectionID, p.Request); errors.Is(e, platform.ErrCircuit) {
		return river.JobSnooze(3 * time.Second)
	} else if e != nil {
		return e
	}
	claimed := false
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		ok, err := platform.VoiceChannelAvailable(tx, v.ConnectionID, saved.ConcurrencyLimit, v.ID)
		if err != nil || !ok {
			return err
		}
		r := tx.Model(&Voice{}).Where("id=? AND status IN ?", v.ID, []string{"queued", "uploading"}).Updates(map[string]any{"status": "uploading", "updated_at": time.Now().UTC()})
		claimed = r.RowsAffected == 1
		return r.Error
	})
	if e != nil {
		return e
	}
	if !claimed {
		return river.JobSnooze(3 * time.Second)
	}
	fileID := v.UpstreamFileID
	if fileID == nil {
		var asset Asset
		e := s.DB.ORM.WithContext(callCtx).Table("audio_assets").Where("id=? AND user_id=?", *v.SampleAssetID, *v.UserID).Take(&asset).Error
		if e != nil {
			return s.finishVoice(ctx, v.ID, "failed", "audio_sample_unavailable")
		}
		data, e := s.Storage.ReadObject(callCtx, asset.StorageProfileID, asset.StorageKey)
		if e != nil {
			return river.JobSnooze(5 * time.Second)
		}
		uploaded, e := s.Upstream.MiniMaxUploadVoice(callCtx, saved.connection(), data, asset.ContentType)
		if e != nil {
			// Uploading has no synthesis/clone side effect; transient transport failures may retry.
			var up *apimart.Error
			if errors.As(e, &up) && (up.Uncertain || up.Code == "upstream_rate_limited") {
				return river.JobSnooze(5 * time.Second)
			}
			return s.finishVoice(ctx, v.ID, "failed", errorCode(e))
		}
		fileID = &uploaded
		if e = s.DB.ORM.WithContext(ctx).Model(&Voice{}).Where("id=? AND status='uploading'", v.ID).Update("upstream_file_id", uploaded).Error; e != nil {
			return errors.New("generation_database_unavailable")
		}
	}
	r := s.DB.ORM.WithContext(ctx).Model(&Voice{}).Where("id=? AND status='uploading'", v.ID).Update("status", "cloning")
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return nil
	}
	if v.BillingProtocol > 0 {
		if e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error { return credits.AdvanceExecutionTx(tx, "voice:"+v.ID, "sent", "", nil) }); e != nil {
			return e
		}
	}
	e = s.Upstream.MiniMaxClone(callCtx, saved.connection(), *fileID, v.ProviderKey)
	if err := platform.RecordCircuit(context.WithoutCancel(ctx), s.DB.ORM, v.ConnectionID, p.Request, e != nil); err != nil {
		return err
	}
	if e != nil {
		status := "failed"
		var up *apimart.Error
		if errors.As(e, &up) && up.Uncertain {
			status = "uncertain"
		}
		return s.finishVoiceDisposition(ctx, v.ID, status, errorCode(e), status == "failed")
	}
	return s.finishVoice(ctx, v.ID, "ready", "")
}

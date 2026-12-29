package generation

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
	"time"
)

type voiceSample struct {
	UserID      string `gorm:"primaryKey"`
	RequestID   string `gorm:"primaryKey"`
	RequestHash string
	AssetID     string
	Source      string
	DurationMS  int64
	CreatedAt   time.Time
}

func (voiceSample) TableName() string { return "audio_voice_samples" }

type VoiceSampleResult struct {
	Asset      Asset `json:"asset"`
	DurationMS int64 `json:"durationMs"`
}

func (s *Service) UploadVoiceSample(ctx context.Context, user, requestID, source string, data []byte) (VoiceSampleResult, error) {
	var result VoiceSampleResult
	if !validID(requestID) || (source != "recorded" && source != "uploaded") || len(data) > 20*1024*1024 {
		return result, ErrVoiceInvalid
	}
	info, e := storage.InspectAudioDetails(data)
	if e != nil || info.DurationMS < 10000 || info.DurationMS > 300000 {
		return result, ErrVoiceInvalid
	}
	h := sha256.New()
	h.Write([]byte(source + "\x00"))
	h.Write(data)
	hash := hex.EncodeToString(h.Sum(nil))
	e = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,73))", user).Error; e != nil {
			return e
		}
		var sample voiceSample
		err := tx.Where("user_id=? AND request_id=?", user, requestID).Take(&sample).Error
		if err == nil {
			if sample.RequestHash != hash {
				return ErrVoiceConflict
			}
			result.DurationMS = sample.DurationMS
			return tx.Table("audio_assets").Where("user_id=? AND id=?", user, sample.AssetID).Take(&result.Asset).Error
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		// Other media upload contracts share account request IDs and the same upload lock.
		for _, table := range []string{"image_upload_requests", "media_upload_requests", "agent_image_upload_requests"} {
			var n int64
			if e := tx.Table(table).Where("user_id=? AND request_id=?", user, requestID).Count(&n).Error; e != nil {
				return e
			}
			if n > 0 {
				return ErrVoiceConflict
			}
		}
		setting, e := platform.Read(tx)
		if e != nil {
			return e
		}
		if e = platform.Upload(tx, user, setting.Policy, int64(len(data))); e != nil {
			return e
		}
		profile, e := s.Storage.ActiveProfile(tx)
		if e != nil {
			return e
		}
		id := newID()
		object, e := s.Storage.PutAudioObject(ctx, profile, id, data)
		if e != nil {
			return e
		}
		result = VoiceSampleResult{Asset: Asset{ID: id, UserID: user, StorageProfileID: object.ProfileID, StorageBackend: object.Backend, StorageKey: object.Key, ContentType: info.MIME, ByteSize: info.Size}, DurationMS: info.DurationMS}
		if e = tx.Table("audio_assets").Create(&result.Asset).Error; e != nil {
			return e
		}
		return tx.Create(&voiceSample{UserID: user, RequestID: requestID, RequestHash: hash, AssetID: id, Source: source, DurationMS: info.DurationMS}).Error
	})
	if e != nil {
		return VoiceSampleResult{}, e
	}
	result.Asset.URL = "/api/v1/audio-assets/" + result.Asset.ID
	return result, nil
}

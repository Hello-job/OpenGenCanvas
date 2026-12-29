package assets

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

type agentImageReceipt struct {
	UserID      string `gorm:"primaryKey"`
	RequestID   string `gorm:"primaryKey"`
	RequestHash string
	AssetID     string
	CreatedAt   time.Time
}

func (agentImageReceipt) TableName() string { return "agent_image_upload_requests" }

// Agent uploads are owned assets. Uploading accepts no execution permission and
// never creates a canvas, session, Agent run or billable generation job.
func (s *Service) UploadAgentImage(ctx context.Context, user string, in UploadInput, data []byte) (Asset, error) {
	if in.ScopeID != "" && in.ScopeID != scope.PersonalID(user) {
		return Asset{}, scope.ErrFeatureUnavailable
	}
	if !validID(in.RequestID) || in.CanvasID != "" || in.NodeID != "" || in.SourceAssetID != "" || in.SessionID != "" || in.CanvasRevision != 0 || in.LeaseGeneration != 0 {
		return Asset{}, ErrInvalid
	}
	info, err := storage.Inspect(data)
	if err != nil {
		return Asset{}, ErrInvalid
	}
	if _, _, err = image.Decode(bytes.NewReader(data)); err != nil {
		return Asset{}, ErrInvalid
	}
	sum := sha256.Sum256(data)
	digest := hex.EncodeToString(sum[:])
	var result Asset
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, user); err != nil {
			return err
		}
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 73))", user).Error; err != nil {
			return err
		}
		var voiceRequests int64
		if e := tx.Table("audio_voice_samples").Where("user_id=? AND request_id=?", user, in.RequestID).Count(&voiceRequests).Error; e != nil {
			return e
		}
		if voiceRequests > 0 {
			return ErrConflict
		}
		var receipt agentImageReceipt
		err := tx.First(&receipt, "user_id = ? AND request_id = ?", user, in.RequestID).Error
		if err == nil {
			if receipt.RequestHash != digest {
				return ErrConflict
			}
			return tx.First(&result, "id = ? AND user_id = ?", receipt.AssetID, user).Error
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		setting, err := platform.Read(tx)
		if err != nil {
			return err
		}
		if err := platform.Upload(tx, user, setting.Policy, int64(len(data))); err != nil {
			return err
		}
		profile, err := s.Storage.ActiveProfile(tx)
		if err != nil {
			return err
		}
		id := newID()
		object, err := s.Storage.PutObject(ctx, profile, id, data, false)
		if err != nil {
			return err
		}
		result = Asset{StorageProfileID: object.ProfileID, ID: id, UserID: user, StorageBackend: object.Backend, StorageKey: object.Key, ContentType: info.MIME, ByteSize: info.Size, Width: info.Width, Height: info.Height}
		if err := tx.Create(&result).Error; err != nil {
			return err
		}
		return tx.Create(&agentImageReceipt{UserID: user, RequestID: in.RequestID, RequestHash: digest, AssetID: id}).Error
	})
	if err != nil {
		return Asset{}, err
	}
	result.URL = "/api/v1/image-assets/" + result.ID
	return result, nil
}

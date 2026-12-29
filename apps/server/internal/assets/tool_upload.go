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

type toolUploadReceipt struct {
	UserID      string `gorm:"primaryKey"`
	RequestID   string `gorm:"primaryKey"`
	ScopeID     string
	RequestHash string
	AssetID     string
	CreatedAt   time.Time
}

// UploadToolImage creates only an owned reference asset, never a paid task.
func (s *Service) UploadToolImage(ctx context.Context, user, scopeID, requestID string, data []byte) (Asset, error) {
	return s.uploadToolReference(ctx, user, scopeID, requestID, "image", data)
}

func (s *Service) UploadToolVideo(ctx context.Context, user, scopeID, requestID string, data []byte) (Asset, error) {
	if len(data) > 64*1024*1024 {
		return Asset{}, ErrInvalid
	}
	return s.uploadToolReference(ctx, user, scopeID, requestID, "video", data)
}

func (s *Service) UploadToolAudio(ctx context.Context, user, scopeID, requestID string, data []byte) (Asset, error) {
	if len(data) > 16*1024*1024 {
		return Asset{}, ErrInvalid
	}
	return s.uploadToolReference(ctx, user, scopeID, requestID, "audio", data)
}

func (s *Service) uploadToolReference(
	ctx context.Context, user, scopeID, requestID, kind string, data []byte,
) (Asset, error) {
	if scopeID == "" || !validID(requestID) {
		return Asset{}, ErrInvalid
	}
	if kind == "image" {
		if _, err := storage.Inspect(data); err != nil {
			return Asset{}, ErrInvalid
		}
		if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
			return Asset{}, ErrInvalid
		}
	} else if kind == "audio" {
		if _, err := storage.InspectAudio(data); err != nil {
			return Asset{}, ErrInvalid
		}
	} else if _, err := storage.InspectVideo(data); err != nil {
		return Asset{}, ErrInvalid
	}
	sum := sha256.Sum256(data)
	digest := hex.EncodeToString(sum[:])
	var result Asset
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		result, err = s.uploadToolReferenceTx(ctx, tx, user, scopeID, requestID, kind, data, digest)
		return err
	})
	if err != nil {
		return Asset{}, err
	}
	result.URL = "/api/v1/" + kind + "-assets/" + result.ID
	return result, nil
}

func (s *Service) uploadToolReferenceTx(
	ctx context.Context, tx *gorm.DB, user, scopeID, requestID string,
	kind string, data []byte, digest string,
) (Asset, error) {
	var result Asset
	if err := platform.LockUser(tx, user); err != nil {
		return Asset{}, err
	}
	if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 73))", user).Error; err != nil {
		return Asset{}, err
	}
	if scopeID == scope.PersonalID(user) {
		if err := scope.EnsurePersonal(tx, user); err != nil {
			return Asset{}, err
		}
	}
	if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
		return Asset{}, err
	}
	var receipt toolUploadReceipt
	receipts := "tool_" + kind + "_upload_requests"
	err := tx.Table(receipts).First(&receipt, "user_id=? AND request_id=?", user, requestID).Error
	if err == nil {
		if receipt.ScopeID != scopeID || receipt.RequestHash != digest {
			return Asset{}, ErrConflict
		}
		err = tx.Table(mediaTable(kind)).First(&result, "id=? AND scope_id=?", receipt.AssetID, scopeID).Error
		return result, err
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return Asset{}, err
	}
	if _, err := scope.Resolve(tx, user, scopeID, scope.Write); err != nil {
		return Asset{}, err
	}
	if err := scope.LockResources(tx, scopeID); err != nil {
		return Asset{}, err
	}
	setting, err := platform.Read(tx)
	if err != nil {
		return Asset{}, err
	}
	chargeUpload := platform.Upload
	if kind == "video" {
		chargeUpload = platform.UploadMedia
	}
	if err := chargeUpload(tx, user, setting.Policy, int64(len(data)), scopeID); err != nil {
		return Asset{}, err
	}
	profile, err := s.Storage.ActiveProfile(tx)
	if err != nil {
		return Asset{}, err
	}
	id := newID()
	var object storage.Object
	if kind == "audio" {
		object, err = s.Storage.PutAudioObject(ctx, profile, id, data)
	} else {
		object, err = s.Storage.PutObject(ctx, profile, id, data, kind == "video")
	}
	if err != nil {
		return Asset{}, err
	}
	if err := createMediaUploadAsset(tx, mediaTable(kind), id, user, scopeID, object, &result); err != nil {
		return Asset{}, err
	}
	err = tx.Table(receipts).Create(&toolUploadReceipt{UserID: user, RequestID: requestID, ScopeID: scopeID,
		RequestHash: digest, AssetID: id}).Error
	return result, err
}

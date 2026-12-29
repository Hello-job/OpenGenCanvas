package assets

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"image"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"strings"
	"time"
)

var ErrInvalid = errors.New("invalid_image_asset")
var ErrConflict = errors.New("image_upload_conflict")

type UploadInput struct {
	Collaboration   *canvas.WriteContext     `json:"collaboration,omitempty"`
	ScopeID         string                   `json:"scopeId,omitempty"`
	RequestID       string                   `json:"requestId"`
	CanvasID        string                   `json:"canvasId"`
	CanvasRevision  int64                    `json:"canvasRevision"`
	SessionID       string                   `json:"sessionId"`
	LeaseGeneration int64                    `json:"leaseGeneration"`
	NodeID          string                   `json:"nodeId"`
	SourceAssetID   string                   `json:"sourceAssetId"`
	Composition     *canvas.LayerComposition `json:"composition,omitempty"`
}
type uploadReceipt struct {
	UserID      string `gorm:"primaryKey"`
	RequestID   string `gorm:"primaryKey"`
	CanvasID    string
	RequestHash string
	AssetID     string
	CreatedAt   time.Time
}

func (uploadReceipt) TableName() string { return "image_upload_requests" }

type Service struct {
	DB       *gorm.DB
	Storage  *storage.Store
	Canvases *canvas.Service
}

func validID(id string) bool {
	if len(id) != 36 || id[8] != '-' || id[13] != '-' || id[18] != '-' || id[23] != '-' {
		return false
	}
	_, e := hex.DecodeString(strings.ReplaceAll(id, "-", ""))
	return e == nil
}
func newID() string {
	var b [16]byte
	if _, e := rand.Read(b[:]); e != nil {
		panic("random source unavailable")
	}
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	v := hex.EncodeToString(b[:])
	return v[:8] + "-" + v[8:12] + "-" + v[12:16] + "-" + v[16:20] + "-" + v[20:]
}

// UploadCrop archives an independent asset; creating the result node uses the normal canvas batch.
// Receipt and asset metadata commit together. Files are retained for undo/redo and unknown outcomes.
func (s *Service) UploadCrop(ctx context.Context, user string, in UploadInput, data []byte) (Asset, error) {
	return s.upload(ctx, user, in, data, "", validateCrop)
}

func (s *Service) UploadPanorama(ctx context.Context, user string, in UploadInput, data []byte) (Asset, error) {
	return s.upload(ctx, user, in, data, "panorama", func(_ *gorm.DB, _ image.Image, info storage.Info, _ Asset) error {
		if info.Width > 8192 || info.Height > 8192 {
			return ErrInvalid
		}
		return nil
	})
}

type editValidator func(*gorm.DB, image.Image, storage.Info, Asset) error

func validateCrop(_ *gorm.DB, _ image.Image, info storage.Info, source Asset) error {
	if info.Width > source.Width || info.Height > source.Height {
		return ErrInvalid
	}
	return nil
}

func (s *Service) upload(ctx context.Context, user string, in UploadInput, data []byte, purpose string, validate editValidator) (Asset, error) {
	var result Asset
	if (in.Composition != nil) != (purpose == "composition\x00") {
		return result, ErrInvalid
	}
	importing := purpose == "import\x00"
	if importing && (in.NodeID != "" || in.SourceAssetID != "") {
		return result, ErrInvalid
	}
	if s.Canvases == nil || !validID(in.RequestID) || !validID(in.CanvasID) || (!importing && (!validID(in.NodeID) || !validID(in.SourceAssetID))) || !validID(in.SessionID) || in.CanvasRevision < 0 || in.LeaseGeneration < 1 {
		return result, ErrInvalid
	}
	info, err := storage.Inspect(data)
	if err != nil || (!importing && info.MIME != "image/png") {
		return result, ErrInvalid
	}
	// Decode the complete file: a valid header alone is not a valid image.
	decoded, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return result, ErrInvalid
	}
	raw, _ := json.Marshal(in)
	hash := sha256.New()
	hash.Write([]byte(purpose))
	hash.Write(raw)
	hash.Write(data)
	digest := hex.EncodeToString(hash.Sum(nil))
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, user); err != nil {
			return err
		}
		// Serialize retries across canvases as request IDs are scoped to the account.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 73))", user).Error; err != nil {
			return err
		}
		var mediaCount int64
		if err := tx.Table("media_upload_requests").Where("user_id = ? AND request_id = ?", user, in.RequestID).Count(&mediaCount).Error; err != nil {
			return err
		}
		if mediaCount != 0 {
			return ErrConflict
		}
		var voiceRequests int64
		if e := tx.Table("audio_voice_samples").Where("user_id=? AND request_id=?", user, in.RequestID).Count(&voiceRequests).Error; e != nil {
			return e
		}
		if voiceRequests > 0 {
			return ErrConflict
		}
		principal, scopeErr := s.Canvases.Context(tx, user, in.CanvasID, scope.Read)
		if scopeErr != nil {
			return scopeErr
		}
		if in.ScopeID != "" && in.ScopeID != principal.ID {
			return ErrConflict
		}
		scopeID := principal.ID
		var receipt uploadReceipt
		err := tx.First(&receipt, "user_id = ? AND request_id = ?", user, in.RequestID).Error
		if err == nil {
			if receipt.RequestHash != digest {
				return ErrConflict
			}
			// Revalidate ownership on receipt reads, but don't require an expired upload lease again.
			return tx.First(&result, "id = ? AND scope_id = ?", receipt.AssetID, scopeID).Error
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if _, err := scope.Resolve(tx, user, scopeID, scope.Write); err != nil {
			return err
		}
		if err := scope.LockResources(tx, scopeID); err != nil {
			return err
		}

		if importing {
			err = s.Canvases.AuthorizeImageUpload(tx, user, in.CanvasID, in.CanvasRevision, canvas.Access{SessionID: in.SessionID, Generation: in.LeaseGeneration, Collaboration: in.Collaboration})
		} else {
			err = s.Canvases.AuthorizeMediaEdit(tx, user, in.CanvasID, in.NodeID, in.SourceAssetID, "image", in.CanvasRevision, canvas.Access{SessionID: in.SessionID, Generation: in.LeaseGeneration, Collaboration: in.Collaboration})
		}
		if err != nil {
			return err
		}
		if !importing {
			var source Asset
			if err = tx.First(&source, "id = ? AND scope_id = ?", in.SourceAssetID, scopeID).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return canvas.ErrNotFound
				}
				return err
			}
			if err = validate(tx, decoded, info, source); err != nil {
				return err
			}
		}
		setting, err := platform.Read(tx)
		if err != nil {
			return err
		}
		if err = platform.Upload(tx, user, setting.Policy, int64(len(data)), scopeID); err != nil {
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
		result = Asset{ScopeID: scopeID, StorageProfileID: object.ProfileID, ID: id, UserID: user, StorageBackend: object.Backend, StorageKey: object.Key, ContentType: info.MIME, ByteSize: info.Size, Width: info.Width, Height: info.Height}
		if err = tx.Create(&result).Error; err != nil {
			return err
		}
		return tx.Create(&uploadReceipt{UserID: user, RequestID: in.RequestID, CanvasID: in.CanvasID, RequestHash: digest, AssetID: id}).Error
	})
	if err != nil {
		return Asset{}, err
	}
	result.URL = "/api/v1/image-assets/" + result.ID
	return result, nil
}

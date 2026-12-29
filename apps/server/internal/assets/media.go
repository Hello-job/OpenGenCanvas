package assets

import (
	"bytes"
	"context"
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
	"time"
)

type MediaUploadInput struct {
	Collaboration     *canvas.WriteContext `json:"collaboration,omitempty"`
	ScopeID           string               `json:"scopeId,omitempty"`
	DocumentUpdatedAt string               `json:"documentUpdatedAt,omitempty"`
	RequestID         string               `json:"requestId"`
	CanvasID          string               `json:"canvasId"`
	CanvasRevision    int64                `json:"canvasRevision"`
	SessionID         string               `json:"sessionId"`
	LeaseGeneration   int64                `json:"leaseGeneration"`
	Kind              string               `json:"kind"`
	Purpose           string               `json:"purpose"`
	NodeID            string               `json:"nodeId,omitempty"`
	SourceAssetID     string               `json:"sourceAssetId,omitempty"`
}
type mediaUploadReceipt struct {
	UserID      string `gorm:"primaryKey"`
	RequestID   string `gorm:"primaryKey"`
	CanvasID    string
	RequestHash string
	AssetKind   string
	AssetID     string
	CreatedAt   time.Time
}

func (mediaUploadReceipt) TableName() string { return "media_upload_requests" }

// A lost upload response must be resolved before re-rendering bytes. The saved
// receipt is account/canvas scoped and never exposes storage keys or upload input.
func (s *Service) MediaUploadReceipt(ctx context.Context, user, canvasID, requestID string) (Asset, error) {
	var result Asset
	if !validID(canvasID) || !validID(requestID) {
		return result, canvas.ErrNotFound
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		p, err := s.Canvases.Context(tx, user, canvasID, scope.Read)
		if err != nil {
			return err
		}
		var r mediaUploadReceipt
		if err = tx.First(&r, "user_id=? AND canvas_id=? AND request_id=?", user, canvasID, requestID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return canvas.ErrNotFound
			}
			return err
		}
		table := mediaTable(r.AssetKind)
		if table == "" {
			return ErrInvalid
		}
		if err = tx.Table(table).Where("id=? AND scope_id=?", r.AssetID, p.ID).Take(&result).Error; err != nil {
			return err
		}
		result.URL = "/api/v1/" + r.AssetKind + "-assets/" + result.ID
		return nil
	})
	return result, err
}
func mediaTable(kind string) string {
	switch kind {
	case "image":
		return "image_assets"
	case "video":
		return "video_assets"
	case "audio":
		return "audio_assets"
	}
	return ""
}
func (s *Service) ReadMedia(ctx context.Context, user, kind, id string) (Asset, error) {
	var a Asset
	table := mediaTable(kind)
	if table == "" || !validID(id) {
		return a, canvas.ErrNotFound
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		p, err := scope.Resource(tx, user, table, id, scope.Read)
		if errors.Is(err, scope.ErrNotFound) {
			return canvas.ErrNotFound
		}
		if err != nil {
			return err
		}
		return tx.Table(table).Where("id=? AND scope_id=?", id, p.ID).Take(&a).Error
	})
	a.URL = "/api/v1/" + kind + "-assets/" + a.ID
	return a, err
}
func (s *Service) UploadMedia(ctx context.Context, user string, in MediaUploadInput, data []byte) (Asset, error) {
	var result Asset
	table := mediaTable(in.Kind)
	directorExport := in.Purpose == "director-shot" && in.Kind == "image" || in.Purpose == "director-video" && in.Kind == "video"
	derived := in.Purpose != "upload"
	validPurpose := directorExport || in.Purpose == "upload" || (in.Purpose == "frame" && in.Kind == "image") || ((in.Purpose == "trim" || in.Purpose == "separate-video") && in.Kind == "video") || ((in.Purpose == "separate-audio" || in.Purpose == "trim-audio") && in.Kind == "audio")
	if (directorExport && (in.DocumentUpdatedAt == "" || in.SourceAssetID != "")) || (!directorExport && in.DocumentUpdatedAt != "") || s.Canvases == nil || table == "" || !validPurpose || !validID(in.RequestID) || !validID(in.CanvasID) || !validID(in.SessionID) || in.CanvasRevision < 0 || in.LeaseGeneration < 1 || (derived && (!validID(in.NodeID) || (!directorExport && !validID(in.SourceAssetID)))) || (!derived && (in.NodeID != "" || in.SourceAssetID != "")) {
		return result, ErrInvalid
	}
	var info storage.Info
	var err error
	switch in.Kind {
	case "video":
		info, err = storage.InspectVideo(data)
	case "audio":
		info, err = storage.InspectAudio(data)
	case "image":
		info, err = storage.Inspect(data)
		if err == nil {
			_, _, err = image.Decode(bytes.NewReader(data))
		}
	}
	if err != nil || ((in.Purpose == "frame" || in.Purpose == "director-shot") && info.MIME != "image/png") || (in.Purpose == "trim-audio" && info.MIME != "audio/wav") {
		return result, ErrInvalid
	}
	raw, _ := json.Marshal(in)
	h := sha256.New()
	h.Write(raw)
	h.Write(data)
	digest := hex.EncodeToString(h.Sum(nil))
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, user); err != nil {
			return err
		}
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 73))", user).Error; err != nil {
			return err
		}
		var legacy int64
		if err := tx.Model(&uploadReceipt{}).Where("user_id = ? AND request_id = ?", user, in.RequestID).Count(&legacy).Error; err != nil {
			return err
		}
		if legacy != 0 {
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
		var receipt mediaUploadReceipt
		e := tx.First(&receipt, "user_id = ? AND request_id = ?", user, in.RequestID).Error
		if e == nil {
			if receipt.RequestHash != digest {
				return ErrConflict
			}
			return tx.Table(table).Where("id = ? AND scope_id = ?", receipt.AssetID, scopeID).Take(&result).Error
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		if _, err := scope.Resolve(tx, user, scopeID, scope.Write); err != nil {
			return err
		}
		if err := scope.LockResources(tx, scopeID); err != nil {
			return err
		}

		access := canvas.Access{SessionID: in.SessionID, Generation: in.LeaseGeneration, Collaboration: in.Collaboration}
		if directorExport {
			if e = s.Canvases.AuthorizeDirectorExport(tx, user, in.CanvasID, in.NodeID, in.CanvasRevision, access, in.DocumentUpdatedAt); e != nil {
				return e
			}
		} else if derived {
			sourceKind := "video"
			if in.Purpose == "trim-audio" {
				sourceKind = "audio"
			}
			if e = s.Canvases.AuthorizeMediaEdit(tx, user, in.CanvasID, in.NodeID, in.SourceAssetID, sourceKind, in.CanvasRevision, access); e != nil {
				return e
			}
			var source Asset
			if e = tx.Table(mediaTable(sourceKind)).Where("id = ? AND scope_id = ?", in.SourceAssetID, scopeID).Take(&source).Error; e != nil {
				if errors.Is(e, gorm.ErrRecordNotFound) {
					return canvas.ErrNotFound
				}
				return e
			}
			if in.Kind != "audio" {
				matches := func(w, h int) bool {
					return (info.Width == w && info.Height == h) || (info.Width == h && info.Height == w)
				}
				// Browser frame capture honors rotation; H.264 export pads odd dimensions to even pixels.
				if !matches(source.Width, source.Height) && !(in.Kind == "video" && matches((source.Width+1)/2*2, (source.Height+1)/2*2)) {
					return ErrInvalid
				}
			}
		} else if e = s.Canvases.AuthorizeImageUpload(tx, user, in.CanvasID, in.CanvasRevision, access); e != nil {
			return e
		}
		setting, e := platform.Read(tx)
		if e != nil {
			return e
		}
		uploadUsage := platform.UploadMedia
		if in.Kind == "image" {
			uploadUsage = platform.Upload
		}
		if e = uploadUsage(tx, user, setting.Policy, int64(len(data)), scopeID); e != nil {
			return e
		}
		profile, e := s.Storage.ActiveProfile(tx)
		if e != nil {
			return e
		}
		id := newID()
		var object storage.Object
		if in.Kind == "audio" {
			object, e = s.Storage.PutAudioObject(ctx, profile, id, data)
		} else {
			object, e = s.Storage.PutObject(ctx, profile, id, data, in.Kind == "video")
		}
		if e != nil {
			return e
		}
		if e = createMediaUploadAsset(tx, table, id, user, scopeID, object, &result); e != nil {
			return e
		}
		return tx.Create(&mediaUploadReceipt{UserID: user, RequestID: in.RequestID, CanvasID: in.CanvasID, RequestHash: digest, AssetKind: in.Kind, AssetID: id}).Error
	})
	if err != nil {
		return Asset{}, err
	}
	result.URL = "/api/v1/" + in.Kind + "-assets/" + result.ID
	return result, nil
}

func createMediaUploadAsset(
	tx *gorm.DB, table, id, user, scopeID string, object storage.Object, result *Asset,
) error {
	record := map[string]any{
		"scope_id": scopeID, "id": id, "user_id": user, "storage_profile_id": object.ProfileID,
		"storage_backend": object.Backend, "storage_key": object.Key, "content_type": object.MIME,
		"byte_size": object.Size, "width": object.Width, "height": object.Height,
	}
	if table == "video_assets" || table == "audio_assets" {
		record["duration_ms"] = object.DurationMS
	}
	if err := tx.Table(table).Create(record).Error; err != nil {
		return err
	}
	return tx.Table(table).Where("id = ?", id).Take(result).Error
}

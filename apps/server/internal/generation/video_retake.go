package generation

import (
	"bytes"
	"encoding/json"
	"errors"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

var (
	ErrRetakeDurationUnavailable = errors.New("video_retake_duration_unavailable")
	ErrRetakeMediaUnavailable    = errors.New("video_retake_media_unavailable")
	ErrRetakeRange               = errors.New("video_retake_range_invalid")
	ErrRetakeClip                = errors.New("video_retake_clip_invalid")
)

type VideoRetake struct {
	SourceAssetID string `json:"sourceAssetId"`
	StartMS       int64  `json:"startMs"`
	EndMS         int64  `json:"endMs"`
}

// Zero is a valid starting position. Distinguish it from an omitted timestamp in the HTTP contract.
func (r *VideoRetake) UnmarshalJSON(data []byte) error {
	var selection struct {
		SourceAssetID string `json:"sourceAssetId"`
		StartMS       *int64 `json:"startMs"`
		EndMS         *int64 `json:"endMs"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&selection); err != nil {
		return err
	}
	if selection.StartMS == nil || selection.EndMS == nil || selection.SourceAssetID == "" {
		return ErrInvalid
	}
	*r = VideoRetake{SourceAssetID: selection.SourceAssetID, StartMS: *selection.StartMS, EndMS: *selection.EndMS}
	return nil
}

func loadRetakeAsset(tx *gorm.DB, scopeID, id string) (Asset, error) {
	var a Asset
	err := tx.Table("video_assets").Where("scope_id=? AND id=?", scopeID, id).Take(&a).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return a, ErrNotFound
	}
	return a, err
}

// Legacy generated assets may predate stored durations. Measure their archived bytes before accepting a selection.
func (s *Service) retakeMedia(tx *gorm.DB, scopeID, id string) (Asset, error) {
	asset, err := loadRetakeAsset(tx, scopeID, id)
	if err != nil || asset.DurationMS > 0 {
		return asset, err
	}
	if asset.ByteSize <= 0 || asset.ByteSize > 100*1024*1024 {
		return Asset{}, ErrRetakeDurationUnavailable
	}
	data, err := s.Storage.ReadObject(tx.Statement.Context, asset.StorageProfileID, asset.StorageKey)
	if err != nil {
		return Asset{}, ErrRetakeMediaUnavailable
	}
	info, err := storage.InspectVideo(data)
	if err != nil || info.DurationMS <= 0 {
		return Asset{}, ErrRetakeDurationUnavailable
	}
	asset.DurationMS = info.DurationMS
	err = tx.Table("video_assets").Where("id=? AND scope_id=? AND duration_ms=0", id, scopeID).
		UpdateColumn("duration_ms", info.DurationMS).Error
	return asset, err
}

func validWanSource(clip Asset) bool {
	return clip.ByteSize <= 100_000_000 && clip.DurationMS >= 2000 && clip.DurationMS <= 10000 &&
		clip.Width >= 240 && clip.Height >= 240 && clip.Width <= 4096 && clip.Height <= 4096 &&
		clip.Width <= 8*clip.Height && clip.Height <= 8*clip.Width
}

func (s *Service) validateRetake(tx *gorm.DB, scopeID string, in Input, model storefront.Execution) error {
	r := in.retake
	if !model.Model.SupportsVideoRetake || !validID(r.SourceAssetID) || len(in.InputVideoAssetIDs) != 1 {
		return ErrInvalid
	}
	if r.StartMS < 0 || r.EndMS <= r.StartMS {
		return ErrRetakeRange
	}
	duration := r.EndMS - r.StartMS
	if duration < 4000 || duration > 10000 {
		return ErrRetakeRange
	}
	source, err := s.retakeMedia(tx, scopeID, r.SourceAssetID)
	if err != nil {
		return err
	}
	if r.EndMS > source.DurationMS {
		return ErrRetakeRange
	}
	clip, err := s.retakeMedia(tx, scopeID, in.InputVideoAssetIDs[0])
	if err != nil {
		return err
	}
	if source.ID == clip.ID && (r.StartMS != 0 || r.EndMS != source.DurationMS) {
		return ErrRetakeClip
	}
	// MOV/MP4 containers may round the final frame when cutting at an arbitrary millisecond.
	if !validWanSource(clip) || clip.DurationMS < duration-100 || clip.DurationMS > duration+100 {
		return ErrRetakeClip
	}
	return nil
}

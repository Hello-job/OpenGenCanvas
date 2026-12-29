package generation

import (
	"encoding/json"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/storefront"
)

// A final render uses the original provider's opaque task identifier, not a video URL.
// Resolve it from the authorized canvas asset, never from user-controlled parameters.
func (s *Service) freezeVideoMode(
	tx *gorm.DB, scope string, in Input, ex storefront.Execution, runtime *runtimeSnapshot,
) error {
	if in.CanvasID == "" || ex.UpstreamModel != "seedance-2.5" || ex.Runtime.Provider != "apimart" ||
		ex.Protocol == nil || ex.Protocol.Manifest != nil {
		return ErrInvalid
	}
	runtime.VideoMode = in.VideoMode
	count := len(in.InputVideoAssetIDs) + len(in.InputAudioAssetIDs)
	switch in.VideoMode {
	case "draft":
		if in.Parameters["resolution"] != "480p" {
			return ErrInvalid
		}
	case "final":
		if !validID(in.DraftAssetID) || len(in.InputAssetIDs)+count != 0 ||
			(in.Parameters["resolution"] != "1080p" && in.Parameters["resolution"] != "4k") {
			return ErrInvalid
		}
		return s.freezeDraftTask(tx, scope, in, ex, runtime)
	case "frames":
		if count != 0 || len(in.InputAssetIDs) != 2 || in.Parameters["ratio"] != "adaptive" {
			return ErrInvalid
		}
	case "reference":
		if count+len(in.InputAssetIDs) == 0 {
			return ErrInvalid
		}
	case "edit", "extend":
		if len(in.InputVideoAssetIDs) != 1 || in.Parameters["ratio"] != "adaptive" {
			return ErrInvalid
		}
	default:
		return ErrInvalid
	}
	return nil
}

func (s *Service) freezeDraftTask(
	tx *gorm.DB, scope string, in Input, ex storefront.Execution, runtime *runtimeSnapshot,
) error {
	var original Task
	if err := tx.Table("image_tasks t").Select("t.*").
		Joins("JOIN video_assets v ON v.task_id=t.id AND v.scope_id=t.scope_id").
		Where("t.scope_id=? AND t.canvas_id=? AND v.id=?", scope, in.CanvasID, in.DraftAssetID).
		Where("t.kind='video' AND t.status='succeeded' AND t.connection_id=? AND t.upstream_model=?",
			ex.ConnectionID, ex.UpstreamModel).Take(&original).Error; err != nil {
		return ErrInvalid
	}
	var frozen runtimeSnapshot
	var parameters map[string]any
	if original.UpstreamTaskID == "" || time.Since(original.CreatedAt) >= 72*time.Hour ||
		s.Models.OpenExecution(original.ID, original.EncryptedRuntime, &frozen) != nil || frozen.VideoMode != "draft" ||
		json.Unmarshal([]byte(original.ParametersJSON), &parameters) != nil {
		return ErrInvalid
	}
	for _, key := range []string{"duration", "ratio", "audio"} {
		if parameters[key] != in.Parameters[key] {
			return ErrInvalid
		}
	}
	runtime.DraftTaskID = original.UpstreamTaskID
	return nil
}

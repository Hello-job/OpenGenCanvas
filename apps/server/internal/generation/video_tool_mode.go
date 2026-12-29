package generation

import (
	"errors"
	"maps"
	"slices"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func validToolVideoMode(in Input) bool {
	switch in.VideoMode {
	case "edit", "extend":
		return len(in.InputVideoAssetIDs) == 1 && in.Parameters["ratio"] == "adaptive"
	case "reference":
		return len(in.InputAssetIDs)+len(in.InputVideoAssetIDs) > 0
	default:
		return false
	}
}

func freezeToolVideoMode(in Input, ex storefront.Execution, runtime *runtimeSnapshot) error {
	if !in.toolVideo || !validToolVideoMode(in) || ex.Protocol == nil || ex.Protocol.Manifest != nil ||
		ex.Runtime.Provider != "apimart" || !slices.Contains(ex.Model.VideoTaskModes, in.VideoMode) {
		return ErrInvalid
	}
	switch ex.UpstreamModel {
	case "kling-v4":
		if in.VideoMode != "reference" || len(in.InputVideoAssetIDs)+len(in.InputAudioAssetIDs) != 0 {
			return ErrInvalid
		}
		// Without this hint Kling treats the two marketing images as first and last frames.
		protocol := *ex.Protocol
		protocol.Defaults = map[string]any{}
		maps.Copy(protocol.Defaults, ex.Protocol.Defaults)
		protocol.Defaults["omni_reference_task_type"] = "reference"
		runtime.Protocol = &protocol
	case "seedance-2.5":
		// SubmitSeedance handles this mode using a dedicated request body.
	default:
		return ErrInvalid
	}
	runtime.VideoMode = in.VideoMode
	return nil
}

func (s *Service) validateVideoInputs(
	tx *gorm.DB, scopeID string, in Input, ex storefront.Execution,
) error {
	m := ex.Protocol.Manifest
	local := localRelayInput(s.InputBaseURL, ex.Runtime, ex.UpstreamModel, m)
	if err := s.validateVideoReferences(tx, scopeID, in.InputVideoAssetIDs, m, local); err != nil {
		return err
	}
	builtin := m == nil && ex.Runtime.Provider == "apimart"
	if builtin && in.retake == nil && len(in.InputVideoAssetIDs) == 1 {
		if err := s.validateRelaySource(tx, scopeID, ex.UpstreamModel, in); err != nil {
			return err
		}
	}
	if len(in.InputAudioAssetIDs) == 0 {
		return nil
	}
	seedance := builtin && ex.UpstreamModel == "seedance-2.5"
	if !seedance && (m == nil || m.AudioField == "") {
		return ErrInvalid
	}
	audio, err := assets.ScopedAudioReference(tx, in.InputAudioAssetIDs[0], scopeID)
	if errors.Is(err, assets.ErrInvalid) {
		return ErrInvalid
	}
	if err != nil || !seedance {
		return err
	}
	return s.validateSeedanceAudio(tx, scopeID, audio, local)
}

func (s *Service) validateRelaySource(tx *gorm.DB, scopeID, model string, in Input) error {
	if model != "seedance-2.5" && model != "wan2.7-videoedit" {
		return nil
	}
	video, err := s.retakeMedia(tx, scopeID, in.InputVideoAssetIDs[0])
	if err != nil {
		return ErrInvalid
	}
	if model == "wan2.7-videoedit" {
		if !validWanSource(video) {
			return ErrInvalid
		}
		return nil
	}
	if video.DurationMS < 2000 || video.DurationMS > 30000 {
		return ErrInvalid
	}
	if in.VideoMode == "edit" && (video.DurationMS < 4000 ||
		in.Parameters["duration"] != float64((video.DurationMS+999)/1000)) {
		return ErrInvalid
	}
	return nil
}

func (s *Service) validateSeedanceAudio(tx *gorm.DB, scopeID string, a Asset, local bool) error {
	if !local && !validInputBase(s.InputBaseURL) {
		return ErrVideoInputDelivery
	}
	if a.ByteSize > 15<<20 || local && a.ContentType != "audio/wav" && a.ContentType != "audio/mpeg" {
		return ErrInvalid
	}
	if a.DurationMS == 0 {
		data, err := s.Storage.ReadObject(tx.Statement.Context, a.StorageProfileID, a.StorageKey)
		if err != nil {
			return err
		}
		info, err := storage.InspectAudioDetails(data)
		if err != nil {
			return ErrInvalid
		}
		a.DurationMS = info.DurationMS
		if err = tx.Table("audio_assets").Where("id=? AND scope_id=? AND duration_ms=0", a.ID, scopeID).
			UpdateColumn("duration_ms", a.DurationMS).Error; err != nil {
			return err
		}
	}
	if a.DurationMS < 2000 || a.DurationMS > 30000 {
		return ErrInvalid
	}
	return nil
}

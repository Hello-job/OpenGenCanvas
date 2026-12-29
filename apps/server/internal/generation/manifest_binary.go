package generation

import (
	"context"
	"encoding/json"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
)

type manifestAudioCheckpoint struct {
	storage.Object
	Bill  *metering.Receipt `json:"bill,omitempty"`
	Usage json.RawMessage   `json:"usage,omitempty"`
}

func isBinaryManifestAudio(task Task, saved runtimeSnapshot) bool {
	return task.Kind == "audio" && (task.Status == "submitting" || task.Status == "processing") &&
		saved.Protocol != nil && saved.Protocol.Manifest != nil && saved.Protocol.Manifest.BinaryAudioMIME() != ""
}

func (s *Service) stageManifestBinary(ctx context.Context, task Task, m models.Manifest,
	result apimart.Task,
) ([]byte, error) {
	info, err := storage.InspectAudio(result.BinaryAudio)
	if err != nil || info.MIME != m.BinaryAudioMIME() {
		return nil, &apimart.Error{Code: "invalid_audio_outputs", Uncertain: true}
	}
	object, err := s.Storage.PutAudioObject(ctx, task.StorageProfileID, task.ID, result.BinaryAudio)
	if err != nil {
		return nil, &apimart.Error{Code: "audio_archive_unconfirmed", Uncertain: true}
	}
	cp := manifestAudioCheckpoint{Object: object, Bill: result.Bill, Usage: result.Usage}
	sealed, err := s.Models.SealExecution(task.ID+":binary-response", cp)
	if err != nil {
		return nil, &apimart.Error{Code: "audio_archive_unconfirmed", Uncertain: true}
	}
	return sealed, nil
}

func (s *Service) resumeManifestBinary(ctx, callCtx context.Context, task Task, saved runtimeSnapshot,
	p platform.Policy,
) error {
	var cp manifestAudioCheckpoint
	if s.Models.OpenExecution(task.ID+":binary-response", task.EncryptedResult, &cp) != nil || cp.Key == "" {
		// A crash can occur after the object write but before the metadata
		// commit. The task-scoped key is safe to reopen locally.
		data, err := s.Storage.ReadObject(callCtx, task.StorageProfileID, task.ID)
		if err != nil {
			return s.finishCurrentTask(ctx, task.ID, &task, "uncertain", "submission_unconfirmed", "uncertain", nil)
		}
		sealed, err := s.stageManifestBinary(callCtx, task, *saved.Protocol.Manifest, apimart.Task{BinaryAudio: data})
		if err != nil || s.Models.OpenExecution(task.ID+":binary-response", sealed, &cp) != nil {
			return s.finishCurrentTask(ctx, task.ID, &task, "uncertain",
				"audio_archive_unconfirmed", "uncertain", nil)
		}
	}
	result := &apimart.Task{Bill: cp.Bill, Usage: cp.Usage}
	if err := s.recordMediaResult(ctx, task, saved.connection(), result); err != nil {
		return err
	}
	return s.checkpointAudio(ctx, task, []audioCheckpointItem{{Stored: &cp.Object}}, p)
}

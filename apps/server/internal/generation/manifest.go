package generation

import (
	"context"
	"opengencanvas.local/server/internal/apimart"
)

// A synchronous response is encrypted in the same checkpoint that advances
// submitting -> processing. Recovery then follows the ordinary archive path.
func (s *Service) submitProtocol(ctx, callCtx context.Context, task Task, saved runtimeSnapshot,
	ids []string, params map[string]any) (string, []byte, string, string, error) {
	protocol, values := operationProtocol(*saved.Protocol, params, saved.ImageOperation)
	images, videos, code := s.protocolReferences(ctx, callCtx, task, saved, ids, protocol.UploadImages)
	if code != "" {
		return "", nil, "", code, nil
	}
	audio, code := s.protocolAudio(ctx, callCtx, task, saved)
	if code != "" {
		return "", nil, "", code, nil
	}
	if err := s.markBilling(ctx, task, "sent", ""); err != nil {
		return "", nil, "", "billing", err
	}
	prompt := operationPrompt(frozenImagePrompt(task, saved), saved.ImageOperation)
	if protocol.Manifest == nil && saved.Provider == "apimart" && task.UpstreamModel == "seedance-2.5" &&
		(saved.VideoMode != "" || audio != "") {
		id, err := s.Upstream.SubmitSeedance(callCtx, saved.connection(), saved.VideoMode,
			saved.DraftTaskID, prompt, values, images, videos, audio)
		return id, nil, "", "", err
	}
	if protocol.Manifest == nil {
		id, err := s.Upstream.SubmitMedia(callCtx, saved.connection(),
			task.UpstreamModel, prompt, values, images, videos, protocol)
		return id, nil, "", "", err
	}
	id, result, err := s.Upstream.SubmitManifest(callCtx, saved.connection(), task.UpstreamModel, prompt, values,
		images, videos, audio, protocol, task.Kind == "video")
	if err != nil || result == nil {
		return id, nil, "", "", err
	}
	if protocol.Manifest.Poll != nil {
		return id, nil, result.GatewayRequestID, "", nil
	}
	if len(result.BinaryAudio) > 0 {
		sealed, err := s.stageManifestBinary(callCtx, task, *protocol.Manifest, *result)
		return "", sealed, "", "", err
	}
	sealed, err := s.Models.SealExecution(task.ID+":submitted", result)
	if err != nil {
		return "", nil, "", "", &apimart.Error{Code: "submission_unconfirmed", Uncertain: true}
	}
	return id, sealed, "", "", nil
}

func (s *Service) pollProtocol(ctx context.Context, task Task, saved runtimeSnapshot) (apimart.Task, error) {
	conn := saved.connection()
	if saved.Protocol != nil && saved.Protocol.Manifest != nil {
		m := saved.Protocol.Manifest
		if m.Poll == nil {
			var result apimart.Task
			err := s.Models.OpenExecution(task.ID+":submitted", task.EncryptedResult, &result)
			return result, err
		}
		return s.Upstream.PollManifest(ctx, conn, *m, task.UpstreamTaskID, task.Kind == "video")
	}
	if task.Kind == "video" {
		return s.Upstream.PollVideo(ctx, conn, task.UpstreamTaskID)
	}
	if saved.orderedLayers() {
		return s.Upstream.PollOrderedLayers(ctx, conn, task.UpstreamTaskID)
	}
	return s.Upstream.Poll(ctx, conn, task.UpstreamTaskID)
}

// A synchronous response and an archive checkpoint share the encrypted
// result column. Distinct authenticated labels disambiguate crash recovery.
func (s *Service) hasSubmittedResult(task Task) bool {
	if task.UpstreamTaskID != "" || len(task.EncryptedResult) == 0 {
		return false
	}
	var result apimart.Task
	return s.Models.OpenExecution(task.ID+":submitted", task.EncryptedResult, &result) == nil
}

func (s *Service) reconcileResumeStatus(task Task) string {
	if len(task.EncryptedResult) > 0 && !s.hasSubmittedResult(task) {
		return "saving"
	}
	return "processing"
}

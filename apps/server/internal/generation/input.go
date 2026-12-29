package generation

import (
	"context"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func validateMediaContext(in Input, kind string) error {
	if in.toolVideo && in.VideoMode != "" {
		if kind != "video" || in.retake != nil || in.avatar != nil || in.DraftAssetID != "" ||
			in.VideoEffectID != "" || in.CanvasID != "" || !validToolVideoMode(in) {
			return ErrInvalid
		}
	} else if (in.VideoMode != "" || in.VideoEffectID != "" || in.DraftAssetID != "") &&
		(kind != "video" || in.CanvasID == "") {
		return ErrInvalid
	}
	if len(in.InputAudioAssetIDs) != 0 && (kind != "video" || (!in.toolVideo && in.CanvasID == "") ||
		in.retake != nil || in.avatar != nil) {
		return ErrInvalid
	}
	if in.VoiceID != "" && (kind != "audio" || in.AudioMode != "tts" || !validID(in.VoiceID)) {
		return ErrVoiceInvalid
	}
	if (kind == "audio" && (!canvas.AudioModeOK(in.AudioMode) ||
		len(in.InputAssetIDs) > 0 || len(in.InputVideoAssetIDs) > 0)) || (kind != "audio" && in.AudioMode != "") {
		return ErrInvalid
	}
	if in.ImageOperation != nil &&
		(kind != "image" || in.CanvasID == "" || !canvas.ImageOperationOK(in.ImageOperation)) {
		return ErrInvalid
	}
	return nil
}

func normalizeGenerationInput(in *Input) error {
	in.Prompt = strings.TrimSpace(in.Prompt)
	if !validID(in.RequestID) || !validGenerationNode(*in) || !validID(in.ModelID) || in.Prompt == "" ||
		len([]rune(in.Prompt)) > 10000 || len(in.TemplateRevision) > 150 ||
		len(in.InputAssetIDs) > 4 || len(in.InputVideoAssetIDs) > 1 {
		return ErrInvalid
	}
	if len(in.InputVideoAssetIDs) == 0 {
		in.InputVideoAssetIDs = nil
	}
	if len(in.InputAudioAssetIDs) > 1 || len(in.InputAudioAssetIDs) == 1 && !validID(in.InputAudioAssetIDs[0]) {
		return ErrInvalid
	}
	if in.InputAssetIDs == nil {
		in.InputAssetIDs = []string{}
	}
	seen := map[string]bool{}
	for _, id := range in.InputAssetIDs {
		if !validID(id) || seen[id] {
			return ErrInvalid
		}
		seen[id] = true
	}
	for _, id := range in.InputVideoAssetIDs {
		if !validID(id) {
			return ErrInvalid
		}
	}
	return nil
}

func (s *Service) resolveTaskModel(
	ctx context.Context, tx *gorm.DB, scopeID, kind string, in Input,
) (storefront.Execution, error) {
	directory := s.Models.WithDB(tx)
	seed := in.QuoteID
	if seed == "" {
		seed = in.RequestID
	}
	intent := models.RouteIntent{RequestID: seed, PromptLength: utf8.RuneCountInString(in.Prompt),
		Parameters: in.Parameters, Images: len(in.InputAssetIDs),
		Videos: len(in.InputVideoAssetIDs), Audios: len(in.InputAudioAssetIDs), Seed: scopeID}
	if in.ImageOperation != nil {
		intent.Action = in.ImageOperation.Kind
	}
	ex, err := directory.ResolveMediaIntent(ctx, in.ModelID, in.TemplateRevision, intent, in.avatar != nil)
	if err != nil {
		return ex, err
	}
	if ex.Model.Kind != kind || (kind == "audio" && ex.Protocol.AudioMode != in.AudioMode) {
		return ex, ErrInvalid
	}
	if in.retake != nil {
		return ex, s.validateRetake(tx, scopeID, in, ex)
	}
	return ex, validateDigitalHumanModel(tx, scopeID, in, ex)
}

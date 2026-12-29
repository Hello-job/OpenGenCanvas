package generation

import (
	"context"
	"database/sql"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
)

// UI trials use the same admission, queue, resource checks, polling and archival as normal tasks.
func (s *Service) TrialTx(ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, user string, d models.PricingDefinition,
	request, prompt, voice string, params map[string]any, images, videos []string) (Task, error) {
	if s.Queue == nil || !models.AuthorizedTrial(ctx, user, d.ID) {
		return Task{}, ErrInvalid
	}
	in := Input{ScopeID: scope.PersonalID(user), RequestID: request, ModelID: d.ID, TemplateRevision: d.Revision,
		NodeID: request, Prompt: prompt, Parameters: params, InputAssetIDs: images, InputVideoAssetIDs: videos,
		AudioMode: d.AudioMode, VoiceID: voice}
	if d.AvatarMode != "" {
		in.toolVideo, in.NodeID = true, ""
		in.avatar = &DigitalHumanSpeech{Text: prompt}
		if len(images) != 1 || len(videos) > 0 || !in.avatar.valid() {
			return Task{}, ErrInvalid
		}
	}
	return s.createTx(ctx, tx, sqlTx, user, in, d.Kind)
}

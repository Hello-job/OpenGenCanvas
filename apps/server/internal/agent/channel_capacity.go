package agent

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storefront"
)

// The first queued run has no upstream history. Move only its root budget.
// After dispatch the per-call switch also has to move the child charge.
func (s *Service) claimRunChannel(tx *gorm.DB, r *Run, snap *snapshot) error {
	ok, err := platform.ChannelAvailable(tx, r.ConnectionID, snap.Concurrency, "")
	if err != nil || ok {
		return err
	}
	if r.StartedAt != nil || r.ParentRunID != nil || r.BillingProtocol == 0 {
		return river.JobSnooze(2 * time.Second)
	}
	for i, a := range snap.Alternatives {
		next := a.apply(*snap, snap.Alternatives[i+1:])
		if !s.canRetarget(next) {
			continue
		}
		ok, err = platform.AlternativeAvailable(tx, a.ConnectionID, a.Concurrency, "")
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		err = platform.CheckRoute(tx, a.ConnectionID, a.Route.ChannelModelID, runPolicy(next).Request)
		if errors.Is(err, platform.ErrCircuit) {
			continue
		}
		if err != nil {
			return err
		}
		err = credits.SwitchChannelTx(tx, "run:"+r.ID, a.Route, nil, "", 0)
		if errors.Is(err, credits.ErrConflict) || errors.Is(err, credits.ErrPricing) {
			continue
		}
		if err != nil {
			return err
		}
		sealed, err := s.Models.SealExecution(r.ID, next)
		if err != nil {
			return err
		}
		updates := map[string]any{"connection_id": a.ConnectionID, "encrypted_snapshot": sealed}
		if err = tx.Model(r).Updates(updates).Error; err != nil {
			return err
		}
		r.ConnectionID, r.EncryptedSnapshot = a.ConnectionID, sealed
		*snap = next
		return nil
	}
	return river.JobSnooze(2 * time.Second)
}

func reverseAlternatives(sel storefront.ChatExecution, mode string) []chatAlternative {
	// Native and extracted-frame prompts have different frozen input contracts.
	var filtered []storefront.ChatExecution
	for _, alt := range sel.Alternatives {
		if videoReverseMode(alt.Model, true) == mode {
			filtered = append(filtered, alt)
		}
	}
	sel.Alternatives = filtered
	return freezeChatAlternatives(sel, false)
}

func (s *Service) canRetarget(snap snapshot) bool {
	if nativeVideo(snap) && (!snap.Config.SupportsVideos || snap.Config.CompatibilityProfile != "gemini-native-v1" ||
		!models.ValidGeminiModelID(snap.UpstreamModel)) {
		return false
	}
	return s.validateChatEndpoint(snap, strings.TrimRight(snap.BaseURL, "/")+"/chat/completions") == nil
}
func (s *Service) retargetChat(ctx context.Context, r Run, snap snapshot, body map[string]json.RawMessage) (
	map[string]json.RawMessage, string, error) {
	if nativeVideo(snap) {
		return s.nativeScriptRequest(ctx, r, snap)
	}
	body["model"] = raw(snap.UpstreamModel)
	return body, strings.TrimRight(snap.BaseURL, "/") + "/chat/completions", nil
}

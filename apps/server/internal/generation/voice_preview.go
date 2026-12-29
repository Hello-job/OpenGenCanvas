package generation

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/credits"
)

type VoicePreviewInput struct {
	RequestID        string `json:"requestId"`
	ModelID          string `json:"modelId"`
	TemplateRevision string `json:"templateRevision"`
	VoiceID          string `json:"voiceId"`
}

func (s *Service) PreviewVoice(ctx context.Context, user string, in VoicePreviewInput) (Task, error) {
	if !validID(in.RequestID) || !validID(in.VoiceID) || !validID(in.ModelID) || in.TemplateRevision == "" {
		return Task{}, ErrVoiceInvalid
	}
	raw, _ := json.Marshal(in)
	sum := sha256.Sum256(raw)
	hash := "voice-preview:" + hex.EncodeToString(sum[:])
	var task Task
	e := credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		// Retrying the same accepted preview survives model edits without creating a paid request.
		err := tx.Where("user_id=? AND request_id=?", user, in.RequestID).Take(&task).Error
		if err == nil {
			if !task.VoicePreview || task.RequestHash != hash {
				return ErrVoiceConflict
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		ex, e := s.voiceExecution(ctx, tx, in.ModelID, in.TemplateRevision, "generation")
		if e != nil {
			return e
		}
		v, e := ownedVoice(tx, user, in.VoiceID, false)
		if e != nil {
			return e
		}
		params := defaultVoiceParameters(ex.Model)
		if ex.Runtime.Provider != "minimax" {
			params["voice"] = v.ProviderKey
		}
		task, e = s.createTx(ctx, tx, sqlTx, user, Input{RequestID: in.RequestID, NodeID: in.VoiceID, ModelID: in.ModelID, TemplateRevision: in.TemplateRevision, AudioMode: "tts", VoiceID: in.VoiceID, Prompt: "你好，这是这个音色的试听。希望这个声音能帮助你讲好每一个故事。", Parameters: params, voicePreview: true, voicePreviewHash: hash}, "audio")
		return e
	})
	if e != nil {
		return Task{}, e
	}
	return s.Get(ctx, user, task.ID)
}

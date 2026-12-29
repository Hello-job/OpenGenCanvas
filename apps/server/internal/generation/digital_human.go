package generation

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

const DigitalHumanSource = "digital-human"

type DigitalHumanSpeech struct {
	Text         string `json:"text,omitempty"`
	Voice        string `json:"voice,omitempty"`
	AudioAssetID string `json:"audioAssetId,omitempty"`
	Motion       string `json:"motion,omitempty"`
}

type DigitalHumanInput struct {
	ScopeID          string         `json:"scopeId"`
	RequestID        string         `json:"requestId"`
	ModelID          string         `json:"modelId"`
	TemplateRevision string         `json:"templateRevision"`
	Parameters       map[string]any `json:"parameters"`
	ImageAssetID     string         `json:"imageAssetId"`
	DigitalHumanSpeech
}

func (s *Service) CreateDigitalHuman(ctx context.Context, user string, input DigitalHumanInput) (Task, error) {
	speech := input.DigitalHumanSpeech
	speech.Text = strings.TrimSpace(speech.Text)
	speech.Motion = strings.TrimSpace(speech.Motion)
	if input.ScopeID == "" || s.Queue == nil || !validID(input.ImageAssetID) || !speech.valid() {
		return Task{}, ErrInvalid
	}
	prompt := speech.Text
	if prompt == "" {
		prompt = "音频驱动数字人"
	}
	return s.submitToolVideo(ctx, user, Input{toolVideo: true, avatar: &speech, ScopeID: input.ScopeID,
		RequestID: input.RequestID, ModelID: input.ModelID, TemplateRevision: input.TemplateRevision,
		Parameters: input.Parameters, Prompt: prompt, InputAssetIDs: []string{input.ImageAssetID}})
}

func (d DigitalHumanSpeech) valid() bool {
	if strings.ContainsRune(d.Text+d.Motion, 0) || utf8.RuneCountInString(d.Motion) > 500 ||
		utf8.RuneCountInString(d.Text) > 10000 {
		return false
	}
	if d.AudioAssetID != "" {
		return validID(d.AudioAssetID) && d.Text == "" && d.Voice == ""
	}
	return d.Text != "" && (d.Voice == "" || models.ValidDigitalHumanVoice(d.Voice))
}

func validateDigitalHumanModel(tx *gorm.DB, scopeID string, in Input, ex storefront.Execution) error {
	avatarModel := ex.Protocol != nil && ex.Protocol.AvatarMode == "portrait-audio"
	if avatarModel != (in.avatar != nil) {
		return ErrInvalid
	}
	if !avatarModel || in.avatar.AudioAssetID == "" {
		return nil
	}
	var audio Asset
	err := tx.Table("audio_assets").Where("scope_id=? AND id=?", scopeID, in.avatar.AudioAssetID).Take(&audio).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrInvalid
	}
	if err != nil {
		return err
	}
	if audio.ByteSize <= 0 || audio.ByteSize > 16*1024*1024 ||
		(audio.ContentType != "audio/mpeg" && audio.ContentType != "audio/wav") {
		return ErrInvalid
	}
	return nil
}

func (s *Service) DigitalHumanTask(ctx context.Context, user, scopeID, id string, byRequest bool) (Task, error) {
	if !validID(id) {
		return Task{}, ErrInvalid
	}
	if byRequest {
		return s.readToolVideo(ctx, user, scopeID, DigitalHumanSource, "user_id=? AND request_id=?", user, id)
	}
	return s.readToolVideo(ctx, user, scopeID, DigitalHumanSource, "id=?", id)
}
func (s *Service) DigitalHumanTasks(ctx context.Context, user string, in ImageToolQuery) (ImageToolPage, error) {
	return s.listToolVideos(ctx, user, in, DigitalHumanSource)
}

func (s *Service) avatarDataURI(ctx context.Context, scopeID, kind, id string) (string, error) {
	a, err := s.frozenAsset(ctx, scopeID, kind, id)
	if err != nil {
		return "", err
	}
	raw, err := s.Storage.ReadObject(ctx, a.StorageProfileID, a.StorageKey)
	if err != nil {
		return "", err
	}
	return "data:" + a.ContentType + ";base64," + base64.StdEncoding.EncodeToString(raw), nil
}

func (s *Service) avatarInput(
	ctx context.Context, task Task, ids []string, params map[string]any,
) (apimart.ViduAvatarInput, error) {
	var in apimart.ViduAvatarInput
	if task.DigitalHuman == nil || len(ids) != 1 {
		return in, ErrInvalid
	}
	speech := task.DigitalHuman
	image, err := s.avatarDataURI(ctx, task.ScopeID, "image", ids[0])
	if err != nil {
		return in, err
	}
	resolution, _ := params["resolution"].(string)
	in = apimart.ViduAvatarInput{Image: image, Text: speech.Text, Voice: speech.Voice,
		Motion: speech.Motion, Resolution: resolution}
	if speech.AudioAssetID != "" {
		in.Audio, err = s.avatarDataURI(ctx, task.ScopeID, "audio", speech.AudioAssetID)
	}
	return in, err
}

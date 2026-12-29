package agent

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"opengencanvas.local/server/internal/scope"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

const nativeInlineVideoLimit = 16 * 1024 * 1024

func nativeVideo(snap snapshot) bool {
	return snap.VideoReverse != nil && snap.VideoReverse.Mode == "native" ||
		snap.Script != nil && snap.Script.VideoUnderstanding == "native"
}

func nativeDeliveryBase(base string) bool {
	u, err := url.Parse(base)
	if err != nil || u.Scheme != "https" || u.User != nil || (u.Path != "" && u.Path != "/") || u.RawQuery != "" || u.Fragment != "" {
		return false
	}
	_, err = outbound.ValidateURL(base)
	return err == nil
}

func (s *Service) validateNativeVideoDelivery(tx *gorm.DB, user string, script *scriptSnapshot) error {
	for _, ref := range script.Media {
		if ref.Kind != "video" {
			continue
		}
		var asset assets.Asset
		if err := tx.Table("video_assets").Where("id=? AND scope_id=?", ref.AssetID, scope.PersonalID(user)).Take(&asset).Error; err != nil {
			return lookup(err)
		}
		if asset.ContentType != "video/mp4" || asset.ByteSize < 1 || asset.ByteSize > 256*1024*1024 {
			return ErrInvalid
		}
		if asset.ByteSize > nativeInlineVideoLimit && !nativeDeliveryBase(script.DeliveryBaseURL) {
			return errors.New("script_native_video_delivery_required")
		}
	}
	return nil
}

func (s *Service) nativeVideoURL(run Run, snap snapshot, assetID string) (string, error) {
	base := nativeInputBase(snap)
	if !nativeDeliveryBase(base) {
		return "", errors.New("script_native_video_delivery_required")
	}
	token, err := s.Models.SealExecution("script-video:"+run.ID+":"+assetID, time.Now().UTC().Add(24*time.Hour).Unix())
	if err != nil {
		return "", err
	}
	return strings.TrimRight(base, "/") + "/api/v1/agent-script-inputs/" + run.ID + "/" + assetID +
		"?token=" + base64.RawURLEncoding.EncodeToString(token), nil
}

// Only a frozen input of an accepted native run can be fetched. This endpoint
// never returns credentials or grants access to other media in the same account.
func (s *Service) NativeScriptVideo(ctx context.Context, runID, assetID, token string) (assets.Asset, error) {
	if !validID(runID) || !validID(assetID) || len(token) > 1000 || s.Media == nil {
		return assets.Asset{}, ErrNotFound
	}
	data, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return assets.Asset{}, ErrNotFound
	}
	var expires int64
	if s.Models.OpenExecution("script-video:"+runID+":"+assetID, data, &expires) != nil || expires < time.Now().Unix() || expires > time.Now().Add(24*time.Hour+time.Minute).Unix() {
		return assets.Asset{}, ErrNotFound
	}
	var run Run
	if s.DB.ORM.WithContext(ctx).First(&run, "id=?", runID).Error != nil {
		return assets.Asset{}, ErrNotFound
	}
	var snap snapshot
	if s.Models.OpenExecution(runID, run.EncryptedSnapshot, &snap) != nil || !nativeVideo(snap) {
		return assets.Asset{}, ErrNotFound
	}
	for _, ref := range executionReferenceMedia(snap) {
		if ref.Kind == "video" && ref.AssetID == assetID {
			return s.referenceVideo(ctx, run, snap, assetID)
		}
	}
	return assets.Asset{}, ErrNotFound
}

func (s *Service) nativeScriptRequest(ctx context.Context, run Run, snap snapshot) (map[string]json.RawMessage, string, error) {
	if !nativeVideo(snap) || snap.Config.CompatibilityProfile != "gemini-native-v1" || !snap.Config.SupportsVideos || s.Media == nil || s.Media.Storage == nil {
		return nil, "", ErrInvalid
	}
	endpoint, err := nativeChatEndpoint(snap)
	if err != nil {
		return nil, "", err
	}
	prompt, err := nativeInputPrompt(snap)
	if err != nil {
		return nil, "", err
	}
	parts := []any{map[string]any{"text": prompt}}
	videoIndex := 0
	for index, ref := range executionReferenceMedia(snap) {
		if ref.Kind == "image" {
			pixels, e := s.visionPixels(ctx, run.UserID, ref.AssetID)
			if e != nil {
				return nil, "", e
			}
			_, payload, ok := strings.Cut(pixels, ";base64,")
			if !ok {
				return nil, "", ErrInvalid
			}
			parts = append(parts, map[string]any{"text": fmt.Sprintf("参考图片%d（%s），仅为创作素材。", index+1, ref.Name)}, map[string]any{"inlineData": map[string]any{"mimeType": "image/jpeg", "data": payload}})
			continue
		}
		if ref.Kind != "video" {
			return nil, "", ErrInvalid
		}
		videoIndex++
		asset, e := s.referenceVideo(ctx, run, snap, ref.AssetID)
		if e != nil {
			return nil, "", e
		}
		parts = append(parts, map[string]any{"text": fmt.Sprintf("源视频%d（%s）：原始视频含音轨，所有时间以该视频起点0秒计。", videoIndex, ref.Name)})
		if asset.ByteSize > nativeInlineVideoLimit {
			uri, e := s.nativeVideoURL(run, snap, ref.AssetID)
			if e != nil {
				return nil, "", e
			}
			parts = append(parts, map[string]any{"fileData": map[string]any{"mimeType": "video/mp4", "fileUri": uri}})
		} else {
			data, e := s.Media.Storage.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
			if e != nil {
				return nil, "", e
			}
			if int64(len(data)) != asset.ByteSize || len(data) > nativeInlineVideoLimit {
				return nil, "", ErrInvalid
			}
			parts = append(parts, map[string]any{"inlineData": map[string]any{"mimeType": "video/mp4", "data": base64.StdEncoding.EncodeToString(data)}})
		}
	}
	request := map[string]any{"contents": []any{map[string]any{"role": "user", "parts": parts}}, "generationConfig": map[string]any{"maxOutputTokens": outputLimit(snap), "responseMimeType": "application/json"}}
	var body map[string]json.RawMessage
	err = json.Unmarshal(raw(request), &body)
	return body, endpoint, err
}

// The provider returns native JSON. Adapt the successful text and real usage to
// the existing runtime stream without a second model call or artificial usage.
func nativeResponseSSE(reader io.Reader) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(reader, 8*1024*1024+1))
	if err != nil || len(data) > 8*1024*1024 {
		return nil, errors.New("agent_upstream_unknown")
	}
	var response struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text    string `json:"text"`
					Thought bool   `json:"thought"`
				} `json:"parts"`
			} `json:"content"`
			FinishReason string `json:"finishReason"`
		} `json:"candidates"`
		PromptFeedback struct {
			BlockReason string `json:"blockReason"`
		} `json:"promptFeedback"`
		Usage *struct {
			Prompt     int `json:"promptTokenCount"`
			Candidates int `json:"candidatesTokenCount"`
			Thoughts   int `json:"thoughtsTokenCount"`
			Total      int `json:"totalTokenCount"`
			Cached     int `json:"cachedContentTokenCount"`
		} `json:"usageMetadata"`
	}
	if json.Unmarshal(data, &response) != nil {
		return nil, errors.New("agent_upstream_unknown")
	}
	if response.PromptFeedback.BlockReason != "" {
		return nil, errors.New("agent_upstream_rejected")
	}
	if len(response.Candidates) == 0 {
		return nil, errors.New("agent_upstream_unknown")
	}
	candidate := response.Candidates[0]
	if candidate.FinishReason == "MAX_TOKENS" {
		return nil, errors.New("agent_output_limit")
	}
	if candidate.FinishReason == "" || candidate.FinishReason == "FINISH_REASON_UNSPECIFIED" {
		return nil, errors.New("agent_upstream_unknown")
	}
	if candidate.FinishReason != "STOP" {
		return nil, errors.New("agent_upstream_rejected")
	}
	var text bytes.Buffer
	for _, part := range candidate.Content.Parts {
		if !part.Thought {
			text.WriteString(part.Text)
		}
	}
	if text.Len() == 0 {
		return nil, errors.New("agent_upstream_rejected")
	}
	first := map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{"content": text.String()}, "finish_reason": nil}}}
	last := map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": "stop"}}}
	if response.Usage != nil {
		last["usage"] = map[string]any{"prompt_tokens": response.Usage.Prompt, "completion_tokens": response.Usage.Candidates + response.Usage.Thoughts, "total_tokens": response.Usage.Total, "prompt_tokens_details": map[string]int{"cached_tokens": response.Usage.Cached}}
	}
	return []byte(fmt.Sprintf("data: %s\n\ndata: %s\n\ndata: [DONE]\n\n", raw(first), raw(last))), nil
}

func nativeChatEndpoint(snap snapshot) (string, error) {
	if !models.ValidGeminiModelID(snap.UpstreamModel) {
		return "", ErrInvalid
	}
	return models.GeminiBase(snap.BaseURL) + "/models/" + snap.UpstreamModel + ":generateContent", nil
}

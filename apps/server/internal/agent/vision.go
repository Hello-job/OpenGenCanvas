package agent

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"strings"

	xdraw "golang.org/x/image/draw"
	"opengencanvas.local/server/internal/imagetools"
	"opengencanvas.local/server/internal/legacy"
	"opengencanvas.local/server/internal/storage"
)

func (s *Service) visionPixels(ctx context.Context, user, assetID string) (string, error) {
	if s.Media == nil || s.Media.Storage == nil {
		return "", ErrUnavailable
	}
	asset, err := s.personalImage(ctx, user, assetID)
	if err != nil {
		return "", err
	}
	data, err := s.Media.Storage.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
	if err != nil {
		return "", err
	}
	data, _, err = imagetools.ReferencePNG(data, asset.ContentType)
	if err != nil {
		return "", err
	}
	return encodeVisionPixels(data)
}

func encodeVisionPixels(data []byte) (string, error) {
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width <= 0 || config.Height <= 0 || int64(config.Width)*int64(config.Height) > 64_000_000 {
		return "", ErrInvalid
	}
	decoded, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return "", ErrInvalid
	}
	bounds := decoded.Bounds()
	w, h := bounds.Dx(), bounds.Dy()
	if w > 1024 || h > 1024 {
		if w >= h {
			h = max(1, h*1024/w)
			w = 1024
		} else {
			w = max(1, w*1024/h)
			h = 1024
		}
	}
	preview := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(preview, preview.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	xdraw.ApproxBiLinear.Scale(preview, preview.Bounds(), decoded, bounds, draw.Over, nil)
	var encoded bytes.Buffer
	for _, quality := range []int{80, 60, 40} {
		encoded.Reset()
		if err := jpeg.Encode(&encoded, preview, &jpeg.Options{Quality: quality}); err != nil {
			return "", err
		}
		if encoded.Len() <= 512*1024 {
			return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(encoded.Bytes()), nil
		}
	}
	return "", ErrInvalid
}

// Pi sees only markers bound to accepted message parts. Only Go can resolve owned
// images; arbitrary data URLs and remote image URLs from the runtime are refused.
func (s *Service) resolveVision(ctx context.Context, run Run, snap snapshot, body map[string]json.RawMessage) error {
	var messages []map[string]json.RawMessage
	if err := json.Unmarshal(body["messages"], &messages); err != nil {
		return ErrInvalid
	}
	allowed := map[string]bool{}
	var inputs []Message
	if err := s.DB.ORM.WithContext(ctx).Table("agent_messages m").Select("m.*").Joins("JOIN agent_runs r ON r.id = m.run_id").Where("r.session_id = ? AND r.user_id = ? AND m.role = 'user' AND (r.status = 'succeeded' OR r.id = ?)", run.SessionID, run.UserID, run.ID).Find(&inputs).Error; err != nil {
		return err
	}
	for _, input := range inputs {
		var content struct {
			Parts           []PromptPart           `json:"parts"`
			StyleReferences []frozenStyleReference `json:"styleReferences"`
		}
		if json.Unmarshal(input.Content, &content) != nil {
			return ErrInvalid
		}
		for _, part := range content.Parts {
			if part.Type == "image" {
				allowed[part.AssetID] = true
			}
		}
		for _, ref := range content.StyleReferences {
			allowed[ref.AssetID] = true
		}
	}
	cache := map[string]string{}
	videos := map[string][]storage.VideoFrame{}
	count := 0
	// Reserve the image budget for the latest user message first. Older messages
	// remain in the transcript, but their pixels may no longer fit this model.
	latestUser := -1
	for index, message := range messages {
		var role string
		_ = json.Unmarshal(message["role"], &role)
		if role == "user" {
			latestUser = index
		}
	}
	for index := len(messages) - 1; index >= 0; index-- {
		message := messages[index]
		var blocks []map[string]json.RawMessage
		if json.Unmarshal(message["content"], &blocks) != nil {
			continue
		}
		imageCount := 0
		for _, block := range blocks {
			var kind string
			_ = json.Unmarshal(block["type"], &kind)
			if kind == "image_url" {
				imageCount++
			}
		}
		if index == latestUser && imageCount > snap.Config.ImageLimit() {
			return errors.New("agent_image_limit")
		}
		omitHistory := index != latestUser && count+imageCount > snap.Config.ImageLimit()
		labels := map[int]string{}
		for blockIndex, block := range blocks {
			var kind string
			_ = json.Unmarshal(block["type"], &kind)
			if kind != "image_url" {
				continue
			}
			var role string
			_ = json.Unmarshal(message["role"], &role)
			if !snap.Config.SupportsImages || role != "user" {
				return ErrInvalid
			}
			var imageURL struct {
				URL string `json:"url"`
			}
			if json.Unmarshal(block["image_url"], &imageURL) != nil {
				return ErrInvalid
			}
			prefix, payload, ok := strings.Cut(imageURL.URL, ";base64,")
			if !ok || (prefix != "data:image/png" && prefix != "data:image/jpeg" && prefix != "data:image/webp") || len(payload) > 200 {
				return ErrInvalid
			}
			decoded, err := base64.StdEncoding.DecodeString(payload)
			if err != nil {
				return ErrInvalid
			}
			marker := legacy.VisionMarker(string(decoded))
			if err := validateVisionMarker(marker, snap, allowed); err != nil {
				return err
			}

			if omitHistory {
				blocks[blockIndex] = map[string]json.RawMessage{
					"type": raw("text"),
					"text": raw("[Earlier image pixels omitted because of the current model image limit; do not infer its appearance from its identifier.]"),
				}
				continue
			}
			count++
			if count*4096+len(body["messages"])+len(body["tools"])+
				outputLimit(snap)+1024 > *snap.Config.ContextWindow {
				return errors.New("agent_context_limit")
			}
			pixels := cache[marker]
			if pixels == "" {
				pixels, labels[blockIndex], err = s.visionMarkerPixels(ctx, run, snap, marker, videos)
				if err != nil {
					return err
				}
				cache[marker] = pixels
			}
			block["image_url"] = raw(map[string]string{"url": pixels, "detail": "auto"})
		}
		annotated := []map[string]json.RawMessage{}
		for i, block := range blocks {
			if labels[i] != "" {
				annotated = append(annotated, map[string]json.RawMessage{"type": raw("text"), "text": raw(labels[i])})
			}
			annotated = append(annotated, block)
		}
		message["content"] = raw(annotated)
	}
	body["messages"] = raw(messages)
	return nil
}

func validateVisionMarker(marker string, snap snapshot, allowed map[string]bool) error {
	if strings.HasPrefix(marker, scriptMediaMarker) {
		_, _, err := scriptMediaIndex(marker, snap)
		return err
	}
	if strings.HasPrefix(marker, skillOutputImageMarker) {
		if !validID(strings.TrimPrefix(marker, skillOutputImageMarker)) {
			return ErrInvalid
		}
		return nil
	}
	assetID := strings.TrimPrefix(marker, imageMarker)
	if !strings.HasPrefix(marker, imageMarker) || !validID(assetID) || !allowed[assetID] {
		return ErrInvalid
	}
	return nil
}

func (s *Service) visionMarkerPixels(ctx context.Context, run Run, snap snapshot, marker string,
	videos map[string][]storage.VideoFrame) (string, string, error) {
	if strings.HasPrefix(marker, skillOutputImageMarker) {
		pixels, err := s.skillOutputPixels(ctx, run, marker)
		return pixels, "", err
	}
	if strings.HasPrefix(marker, scriptMediaMarker) {
		return s.scriptVisionPixels(ctx, run, snap, marker, videos)
	}
	assetID := strings.TrimPrefix(marker, imageMarker)
	if snap.Studio == nil {
		pixels, err := s.visionPixels(ctx, run.UserID, assetID)
		return pixels, "", err
	}
	asset, err := s.Studios.Asset(ctx, run.UserID, snap.Studio.ProjectID, assetID)
	if err != nil {
		return "", "", err
	}
	data, err := s.Studios.Storage.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
	if err != nil {
		return "", "", err
	}
	pixels, err := encodeVisionPixels(data)
	return pixels, "", err
}

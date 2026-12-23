package models

import (
	"fmt"
	"strings"
)

// Presentation is derived from reviewed templates and effective admin overrides,
// rather than user-facing names, upstream responses or unsupported marketing claims.
func describeMedia(templateID string, model PublicModel) (string, string) {
	icon := model.Icon
	if icon == "" {
		icon = mediaFamily(templateID, model.Kind)
	}
	if model.AvatarMode != "" {
		return "人像口播", icon
	}
	if model.Kind == "audio" {
		description := map[string]string{"tts": "语音合成", "music": "音乐生成", "soundEffect": "音效生成"}
		return description[model.AudioMode], icon
	}
	parts := []string{}
	if model.MinImages == 0 && model.MinVideos == 0 {
		if model.Kind == "image" {
			parts = append(parts, "文字生图")
		} else {
			parts = append(parts, "文字生视频")
		}
	}
	if model.MaxImages > 0 {
		parts = append(parts, fmt.Sprintf("参考图最多 %d 张", model.MaxImages))
	}
	if model.MaxVideos > 0 {
		parts = append(parts, "支持视频参考")
	}
	for _, key := range []string{"resolution", "duration"} {
		for _, field := range model.Fields {
			if field.Key != key {
				continue
			}
			labels := []string{}
			if field.Kind == "range" && field.Min != nil && field.Max != nil {
				parts = append(parts, fmt.Sprintf("%g–%g%s", *field.Min, *field.Max, field.Unit))
			}
			for _, option := range field.Options {
				labels = append(labels, option.Label)
			}
			if len(labels) > 0 && len(labels) <= 4 {
				parts = append(parts, strings.Join(labels, "/"))
			}
		}
	}
	return strings.Join(parts, " · "), icon
}

func mediaFamily(templateID, kind string) string {
	id := strings.ToLower(templateID)
	for _, family := range []string{
		"seedream", "seedance", "gemini", "gpt-image", "flux", "qwen", "kling", "veo", "sora", "wan",
		"hailuo", "minimax", "vidu", "grok", "imagen", "midjourney", "hy-image", "mai-image", "happyhorse",
		"pixverse", "skyreels", "z-image",
	} {
		if strings.Contains(id, family) {
			return family
		}
	}
	return kind
}

func directMediaPresentation(row Published, template string, model PublicModel) (string, string) {
	description, icon := describeMedia(template, model)
	if row.DisplayDescription != "" {
		description = row.DisplayDescription
	}
	if row.DisplayIcon != "" {
		icon = row.DisplayIcon
	}
	return description, icon
}

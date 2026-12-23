package models

import (
	"slices"
)

type RouteIntent struct {
	DocumentCount        int            `json:"-"`
	LargestDocumentBytes int64          `json:"-"`
	DocumentBytes        int64          `json:"-"`
	ChatScope            string         `json:"chatScope,omitempty"`
	ReasoningEffort      string         `json:"reasoningEffort,omitempty"`
	NativeVideo          bool           `json:"nativeVideo,omitempty"`
	RequireImages        bool           `json:"requireImages,omitempty"`
	VideoReverseFrames   int            `json:"-"`
	Parameters           map[string]any `json:"parameters"`
	Action               string         `json:"action"`
	Images               int            `json:"images"`
	Videos               int            `json:"videos"`
	Audios               int            `json:"audios,omitempty"`
	Seed                 string         `json:"scopeId,omitempty"`
	RequestID            string         `json:"requestId,omitempty"`
	PromptLength         int            `json:"promptLength,omitempty"`
}

const DocumentMismatch = "文档数量或大小超限"

func ChatMismatch(d PricingDefinition, in RouteIntent) string {
	if d.Kind != "chat" {
		return ""
	}
	if d.Chat == nil {
		return "缺少对话配置"
	}
	if in.DocumentCount > 0 && !d.Chat.documentLimits().Accepts(in) {
		return DocumentMismatch
	}
	native := d.Chat.CompatibilityProfile == "gemini-native-v1"
	if in.ChatScope == "agent" && native {
		return "不支持 Agent 对话"
	}
	if in.ChatScope == "script" && !d.Chat.AllowScript {
		return "不支持脚本"
	}
	if in.NativeVideo && (!native || d.MaxVideos == 0) {
		return "不支持原生视频"
	}
	if in.RequireImages && d.MaxImages == 0 {
		return "不支持图片理解"
	}
	if n := in.VideoReverseFrames; n != 0 && d.MaxVideos == 0 && (n < 0 || d.MaxImages < n) {
		return "不支持视频反推"
	}
	if e := in.ReasoningEffort; e != "" && e != "provider-default" &&
		!slices.Contains(d.Chat.AllowedReasoningEfforts, e) {
		return "推理强度不匹配"
	}
	return ""
}

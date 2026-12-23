package models

import (
	"encoding/json"
	"strings"
	"unicode"
)

const ChatTemplateID = "openai-compatible:chat"

// ChatConfig is consumed by the server-owned Pi runtime; saving never calls the provider.
type ChatConfig struct {
	AllowScript             bool                 `json:"allowScript,omitempty"`
	ResponseMapping         *ChatResponseMapping `json:"responseMapping,omitempty"`
	CompatibilityProfile    string               `json:"compatibilityProfile"`
	MaxTokensField          string               `json:"maxTokensField"`
	IncludeUsage            bool                 `json:"includeUsage"`
	SupportsImages          bool                 `json:"supportsImages"`
	SupportsVideos          bool                 `json:"supportsVideos,omitempty"`
	MaxVideos               *int                 `json:"maxVideos,omitempty"`
	MaxDocuments            *int                 `json:"maxDocuments,omitempty"`
	MaxDocumentMB           *int                 `json:"maxDocumentMB,omitempty"`
	MaxDocumentsMB          *int                 `json:"maxDocumentsMB,omitempty"`
	MaxImages               *int                 `json:"maxImages,omitempty"`
	ContextWindow           *int                 `json:"contextWindow,omitempty"`
	MaxOutputTokens         *int                 `json:"maxOutputTokens,omitempty"`
	CapabilitySource        string               `json:"capabilitySource"`
	AllowedReasoningEfforts []string             `json:"allowedReasoningEfforts"`
	ReasoningEffort         string               `json:"reasoningEffort"`
}

// OutputLimit applies the same model limits to the wire request and its credit budget.
func (c ChatConfig) OutputLimit(policyLimit int) int {
	return max(1, min(policyLimit, *c.MaxOutputTokens, *c.ContextWindow/4))
}

func defaultChatConfig() ChatConfig {
	return ChatConfig{
		CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens",
		AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default",
	}
}

func decodeChatConfig(row *Published) error {
	if row.TemplateID != ChatTemplateID {
		if row.UpstreamModel != nil || row.ChatConfigJSON != nil {
			return ErrInvalid
		}
		return nil
	}
	if row.UpstreamModel == nil || row.ChatConfigJSON == nil {
		return ErrInvalid
	}
	var config ChatConfig
	if json.Unmarshal([]byte(*row.ChatConfigJSON), &config) != nil {
		return ErrInvalid
	}
	row.ChatConfig = &config
	return validateChatConfig(config, row.Enabled)
}

func validChatModelID(id string) bool {
	return len(id) > 0 && len(id) <= 256 && strings.IndexFunc(id, func(r rune) bool {
		return unicode.IsSpace(r) || unicode.IsControl(r)
	}) < 0
}

func applyChatConfig(row *Published, in ModelInput, t Template, creating bool) error {
	if t.Kind != "chat" {
		if in.UpstreamModel != nil || in.ChatConfig != nil {
			return ErrInvalid
		}
		return nil
	}
	if creating {
		if in.UpstreamModel == nil {
			return ErrInvalid
		}
		id := strings.TrimSpace(*in.UpstreamModel)
		if !validChatModelID(id) {
			return ErrInvalid
		}
		row.UpstreamModel = &id
		config := defaultChatConfig()
		row.ChatConfig = &config
	} else {
		// Resolve saved values before changing enabled: an incomplete disabled draft
		// may be completed and enabled atomically in this request.
		if row.ChatConfigJSON == nil || row.UpstreamModel == nil {
			return ErrInvalid
		}
		if in.UpstreamModel != nil && strings.TrimSpace(*in.UpstreamModel) != *row.UpstreamModel {
			return ErrInvalid
		}
		if json.Unmarshal([]byte(*row.ChatConfigJSON), &row.ChatConfig) != nil || row.ChatConfig == nil {
			return ErrInvalid
		}
	}
	if in.ChatConfig != nil {
		config := *in.ChatConfig
		config.CapabilitySource = strings.TrimSpace(config.CapabilitySource)
		row.ChatConfig = &config
	}
	if e := validateChatConfig(*row.ChatConfig, row.Enabled); e != nil {
		return e
	}
	if row.ChatConfig.CompatibilityProfile == "gemini-native-v1" && !ValidGeminiModelID(*row.UpstreamModel) {
		return ErrInvalid
	}
	raw, e := json.Marshal(row.ChatConfig)
	if e != nil {
		return ErrInvalid
	}
	value := string(raw)
	row.ChatConfigJSON = &value
	return nil
}

func validateChatConfig(c ChatConfig, enabled bool) error {
	if !validChatProfile(c) || !validChatMedia(c) || !validChatLimits(c, enabled) {
		return ErrInvalid
	}
	return validateChatReasoning(c)
}

func validChatProfile(c ChatConfig) bool {
	switch c.CompatibilityProfile {
	case "generic-chat-v1", "openai-chat-v1", "deepseek-chat-v1", "gemini-native-v1":
	default:
		return false
	}
	if c.MaxTokensField != "max_tokens" && c.MaxTokensField != "max_completion_tokens" {
		return false
	}
	return c.ResponseMapping == nil || (c.CompatibilityProfile != "gemini-native-v1" && c.ResponseMapping.valid())
}

func validChatMedia(c ChatConfig) bool {
	evidence := strings.TrimSpace(c.CapabilitySource) != ""
	if c.SupportsVideos {
		if c.CompatibilityProfile != "gemini-native-v1" || !evidence ||
			c.MaxVideos == nil || *c.MaxVideos < 1 || *c.MaxVideos > 2 {
			return false
		}
	} else if c.MaxVideos != nil && *c.MaxVideos != 0 {
		return false
	}
	if !c.validDocumentOverrides() ||
		c.MaxImages != nil && (*c.MaxImages < 0 || *c.MaxImages > 32 || (!c.SupportsImages && *c.MaxImages != 0)) {
		return false
	}
	return !c.SupportsImages || ((c.MaxImages == nil || *c.MaxImages >= 1) && evidence &&
		c.CompatibilityProfile != "deepseek-chat-v1")
}

func validChatLimits(c ChatConfig, enabled bool) bool {
	if c.ContextWindow != nil && (*c.ContextWindow < 1 || *c.ContextWindow > 2000000) {
		return false
	}
	if c.MaxOutputTokens != nil && (*c.MaxOutputTokens < 1 || *c.MaxOutputTokens > 131072) {
		return false
	}
	if c.ContextWindow != nil && c.MaxOutputTokens != nil && *c.MaxOutputTokens > *c.ContextWindow {
		return false
	}
	if len([]rune(c.CapabilitySource)) > 1000 || strings.IndexFunc(c.CapabilitySource, unicode.IsControl) >= 0 {
		return false
	}
	return !enabled || (c.ContextWindow != nil && c.MaxOutputTokens != nil &&
		strings.TrimSpace(c.CapabilitySource) != "")
}

func validateChatReasoning(c ChatConfig) error {
	if c.CompatibilityProfile == "gemini-native-v1" &&
		(c.ReasoningEffort != "provider-default" || len(c.AllowedReasoningEfforts) != 0) {
		return ErrInvalid
	}
	if c.AllowedReasoningEfforts == nil || len(c.AllowedReasoningEfforts) > 6 {
		return ErrInvalid
	}
	seen := map[string]bool{}
	for _, effort := range c.AllowedReasoningEfforts {
		switch effort {
		case "minimal", "low", "medium", "high", "xhigh", "max":
		default:
			return ErrInvalid
		}
		if seen[effort] {
			return ErrInvalid
		}
		seen[effort] = true
	}
	if c.ReasoningEffort != "provider-default" && !seen[c.ReasoningEffort] {
		return ErrInvalid
	}
	if len(seen) > 0 && strings.TrimSpace(c.CapabilitySource) == "" {
		return ErrInvalid
	}
	return nil
}

// New executions freeze the effective limit before use. Only pre-limit
// encrypted snapshots can still reach execution without one.
func (c ChatConfig) ImageLimit() int {
	if !c.SupportsImages {
		return 0
	}
	if c.MaxImages == nil {
		return 4
	}
	return *c.MaxImages
}

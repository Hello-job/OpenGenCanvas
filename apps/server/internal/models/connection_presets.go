package models

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
)

// ConnectionPreset describes a reviewed access path using the existing connection and model contracts.
type ConnectionPreset struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	Kind        string       `json:"kind"`
	Provider    string       `json:"provider"`
	BaseURL     string       `json:"baseUrl"`
	ChatProfile string       `json:"chatProfile,omitempty"`
	ChatPresets []ChatPreset `json:"chatPresets,omitempty"`
}

// Deployments may offer optional shortcuts. Manual channel creation never uses their addresses.
func (s *Directory) loadChannelPresets(path string) error {
	if path == "" {
		return nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var presets []ConnectionPreset
	if err := json.Unmarshal(data, &presets); err != nil {
		return err
	}
	ids := map[string]bool{}
	for _, p := range builtinConnectionPresets() {
		ids[p.ID] = true
	}
	for i, p := range presets {
		target, err := endpoint(p.Provider, p.BaseURL)
		if err != nil || strings.TrimSpace(p.BaseURL) == "" || p.Kind != "gateway" ||
			!ValidName(strings.TrimSpace(p.Name)) || !validChatModelID(p.ID) ||
			strings.ContainsAny(p.ID, "/?#") || ids[p.ID] {
			return errors.New("invalid channel preset")
		}
		if err := validatePresetModels(p); err != nil {
			return err
		}
		ids[p.ID] = true
		presets[i].BaseURL = target
	}
	s.channelPresets = presets
	return nil
}

func validatePresetModels(p ConnectionPreset) error {
	if p.Provider != "openai-compatible" && (len(p.ChatPresets) != 0 || p.ChatProfile != "") {
		return ErrInvalid
	}
	seen := map[string]bool{}
	for _, model := range p.ChatPresets {
		if !validChatModelID(model.ID) || seen[model.ID] || !ValidName(strings.TrimSpace(model.Name)) ||
			validateChatConfig(model.Config, false) != nil {
			return ErrInvalid
		}
		seen[model.ID] = true
	}
	return nil
}

func (s *Directory) ConnectionPresets() []ConnectionPreset {
	return append(builtinConnectionPresets(), s.channelPresets...)
}

func builtinConnectionPresets() []ConnectionPreset {
	return []ConnectionPreset{
		{
			ID: "openai", Name: "OpenAI 官方 · Chat Completions", Kind: "official", Provider: "openai-compatible",
			BaseURL: "https://api.openai.com/v1", ChatProfile: "openai-chat-v1",
			ChatPresets: []ChatPreset{astraChatPreset(), openAIChatPreset()},
		},
		{ID: "custom-chat", Name: "OpenAI 兼容", Kind: "custom", Provider: "openai-compatible"},
		{
			ID: "minimax", Name: "MiniMax 官方", Kind: "official", Provider: "minimax",
			BaseURL: "https://api.minimax.io/v1",
		},
		{
			ID: "volcengine", Name: "火山引擎官方", Kind: "official", Provider: "volcengine",
			BaseURL: "https://ark.cn-beijing.volces.com/api/v3",
		},
		{ID: "gemini-veo", Name: "Gemini Veo 兼容", Kind: "custom", Provider: "gemini"},
		{ID: "vidu", Name: "Vidu 官方", Kind: "official", Provider: "vidu", BaseURL: "https://api.vidu.cn"},
		{ID: "metaso", Name: "秘塔", Kind: "gateway", Provider: "metaso", BaseURL: "https://metaso.cn/api/minimax/v2"},
		{ID: "custom-media", Name: "自定义地址", Kind: "custom"},
	}
}

func astraChatPreset() ChatPreset {
	p := openAIChatPreset()
	p.ID, p.Name = "gpt-6.3-astra", "GPT-6.3 Astra"
	p.Config.CapabilitySource = "https://developers.openai.com/api/docs/models/" + p.ID
	p.Config.IncludeUsage = true
	p.Config.SupportsImages = true
	p.Config.AllowedReasoningEfforts = []string{"low", "medium", "high", "xhigh", "max"}
	return p
}

func openAIChatPreset() ChatPreset {
	contextWindow, maxOutput := 1050000, 128000
	return ChatPreset{
		ID: "gpt-5.4", Name: "GPT-5.4", Provider: "openai",
		Config: ChatConfig{
			CompatibilityProfile: "openai-chat-v1", MaxTokensField: "max_completion_tokens",
			ContextWindow: &contextWindow, MaxOutputTokens: &maxOutput,
			CapabilitySource:        "https://developers.openai.com/api/docs/models/gpt-5.4",
			AllowedReasoningEfforts: []string{"low", "medium", "high", "xhigh"}, ReasoningEffort: "provider-default",
		},
	}
}

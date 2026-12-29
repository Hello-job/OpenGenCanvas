package models

import "strings"

// RelayPreset is the credential-free subset of a channel binding. Plugins cannot
// set connection IDs, headers, listing prices or override existing models.
type RelayPreset struct {
	Name          string       `json:"name,omitempty"`
	TemplateID    string       `json:"templateId"`
	UpstreamModel *string      `json:"upstreamModel,omitempty"`
	ChatConfig    *ChatConfig  `json:"chatConfig,omitempty"`
	CustomMedia   *CustomMedia `json:"customMedia,omitempty"`
}

func (r RelayPreset) Input(connection string) ModelInput {
	enabled := true
	return ModelInput{Name: r.Name, ConnectionID: connection, TemplateID: r.TemplateID, Enabled: &enabled,
		UpstreamModel: r.UpstreamModel, ChatConfig: r.ChatConfig, CustomMedia: r.CustomMedia}
}

// ResolveRelayPreset runs the same protocol and capability checks before the
// plugin is offered to an administrator. SaveModel rechecks them at commit.
func ResolveRelayPreset(provider, base string, r RelayPreset) (Template, error) {
	target, err := endpoint(provider, base)
	if err != nil || base != target || base == "" || (provider != "openai-compatible" && provider != "apimart") {
		return Template{}, ErrInvalid
	}
	row := Published{TemplateID: r.TemplateID, CustomMedia: r.CustomMedia, Enabled: true}
	t, ok := row.baseDefinition()
	if !ok || !compatibleChannel(provider, t) || !t.allowsVideoEndpoint(base) {
		return Template{}, ErrInvalid
	}
	if r.Name != "" {
		if !ValidName(r.Name) || r.Name != strings.TrimSpace(r.Name) {
			return Template{}, ErrInvalid
		}
		t.Name = r.Name
	}
	if applyChatConfig(&row, r.Input(""), t, true) != nil {
		return Template{}, ErrInvalid
	}
	if t.Kind == "chat" {
		if r.ChatConfig == nil || r.ChatConfig.CompatibilityProfile == "gemini-native-v1" ||
			r.Name == "" || *row.UpstreamModel != *r.UpstreamModel {
			return Template{}, ErrInvalid
		}
		t.UpstreamModel = *row.UpstreamModel
	} else if !executable(t) || t.UpstreamModel == "" {
		return Template{}, ErrInvalid
	}
	return t, nil
}

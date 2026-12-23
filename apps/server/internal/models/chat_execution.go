package models

import (
	"context"
	"fmt"
)

// ChatModel is the public, credential-free selection contract. Display edits keep the capability revision.
type ChatModel struct {
	GatewayModelID string              `json:"gatewayModelId,omitempty"`
	Availability   *PublicAvailability `json:"availability,omitempty"`
	Tags           []string            `json:"tags,omitempty"`
	PriceTiers     []PublicPrice       `json:"priceTiers,omitempty"`

	Icon        string `json:"icon,omitempty"`
	Description string `json:"description,omitempty"`

	Selection               string         `json:"selection,omitempty"`
	ChannelLabel            string         `json:"channelLabel,omitempty"`
	ID                      string         `json:"id"`
	Name                    string         `json:"name"`
	Revision                string         `json:"revision"`
	SupportsImages          bool           `json:"supportsImages"`
	DocumentLimits          DocumentLimits `json:"documentLimits"`
	MaxImages               int            `json:"maxImages"`
	SupportsVideos          bool           `json:"supportsVideos"`
	MaxVideos               int            `json:"maxVideos"`
	AllowedReasoningEfforts []string       `json:"allowedReasoningEfforts"`
	ReasoningEffort         string         `json:"reasoningEffort"`
}

func publicChatModel(row Published) ChatModel {
	maxVideos := 0
	if row.ChatConfig.SupportsVideos && row.ChatConfig.MaxVideos != nil {
		maxVideos = *row.ChatConfig.MaxVideos
	}
	return ChatModel{
		GatewayModelID: row.GatewayModelID, ID: row.ID, Name: row.Name, Revision: chatRevision(row), Tags: row.Tags,
		Icon: row.DisplayIcon, Description: row.DisplayDescription,
		DocumentLimits: row.ChatConfig.documentLimits(),
		SupportsImages: row.ChatConfig.SupportsImages, MaxImages: row.ChatConfig.ImageLimit(),
		SupportsVideos: row.ChatConfig.SupportsVideos, MaxVideos: maxVideos,
		AllowedReasoningEfforts: append([]string{}, row.ChatConfig.AllowedReasoningEfforts...),
		ReasoningEffort:         row.ChatConfig.ReasoningEffort,
	}
}

type ChatTarget struct {
	ConnectionVersion int64
	TemplateRevision  string
	Model             ChatModel
	ConnectionID      string
	UpstreamModel     string
	Config            ChatConfig
	Runtime           RuntimeConnection
}

func chatRevision(row Published) string { return row.ChatCapabilityRevision() }
func (row Published) ChatCapabilityRevision() string {
	v := row.ChatRevision
	if v == 0 {
		v = row.Version
	}
	return fmt.Sprintf("chat-v1:%d", v)
}
func (s *Directory) ChatChannels(ctx context.Context, scope string) ([]ChatModel, error) {
	s, err := s.ForChatRequest(ctx)
	if err != nil {
		return nil, err
	}

	rows := []struct {
		Published
		ChannelLabel string
	}{}
	query := s.DB.WithContext(ctx).Table("published_models AS m").Select("m.*,c.name AS channel_label").
		Joins("JOIN provider_connections c ON c.id = m.connection_id").
		Where("m.enabled AND m.archived_at IS NULL AND c.enabled AND m.template_id = ?", ChatTemplateID)
	query = query.Order("m.sort_order, m.id")
	if err := query.Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := []ChatModel{}
	for _, row := range rows {
		if e := decodeChatConfig(&row.Published); e != nil {
			return nil, e
		}
		if scope == "agent" && row.ChatConfig.CompatibilityProfile == "gemini-native-v1" {
			continue
		}
		if scope == "script" && !row.ChatConfig.AllowScript {
			continue
		}
		row.ChatConfig.resolveAttachments(*s.chatResources)
		item := publicChatModel(row.Published)
		item.Selection, item.ChannelLabel = "channel", row.ChannelLabel
		out = append(out, item)
	}
	return out, nil
}

// Called inside the accepting business transaction; lock matches admin configuration mutations.
func (s *Directory) PrepareChat(ctx context.Context, id, revision string) (ChatTarget, error) {
	if !ValidID(id) {
		return ChatTarget{}, ErrNotFound
	}
	s, err := s.ForChatRequest(ctx)
	if err != nil {
		return ChatTarget{}, err
	}
	if err := LockCatalogTx(s.DB.WithContext(ctx)); err != nil {
		return ChatTarget{}, err
	}
	var row Published
	if err := s.DB.WithContext(ctx).First(&row,
		"id = ? AND (enabled OR ?) AND archived_at IS NULL AND template_id = ?",
		id, TrialBinding(ctx, id), ChatTemplateID).Error; err != nil {
		return ChatTarget{}, LookupError(err)
	}
	if revision != chatRevision(row) {
		return ChatTarget{}, ErrConflict
	}
	if err := decodeChatConfig(&row); err != nil {
		return ChatTarget{}, err
	}
	if TrialBinding(ctx, id) && (row.UpstreamModel == nil || row.ChatConfig == nil ||
		validateChatConfig(*row.ChatConfig, true) != nil) {
		return ChatTarget{}, ErrInvalid
	}
	row.ChatConfig.resolveAttachments(*s.chatResources)
	var connection Connection
	if e := s.DB.WithContext(ctx).First(&connection, "id = ? AND enabled", row.ConnectionID).Error; e != nil {
		return ChatTarget{}, LookupError(e)
	}
	runtime, err := s.runtime(connection)
	if err != nil {
		return ChatTarget{}, err
	}
	t, _ := template(ChatTemplateID)
	return ChatTarget{Model: publicChatModel(row), ConnectionID: row.ConnectionID,
		ConnectionVersion: connection.Version, TemplateRevision: t.Revision, UpstreamModel: *row.UpstreamModel,
		Config: *row.ChatConfig, Runtime: runtime}, nil
}

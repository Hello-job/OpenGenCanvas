package models

import (
	"context"
	"strings"

	"gorm.io/gorm/clause"
)

type PricingDefinition struct {
	variants UpstreamVariants
	Chat     *ChatConfig `json:"-"`
	PublicModel
	GatewayPricing    bool
	OpenAIImage       bool
	TokenMetering     bool
	ChannelVersion    int64
	ConnectionVersion int64
	ConnectionID      string
	ConnectionName    string
	Provider          string
	UpstreamModel     string
	AccountPricing    bool
	CustomMedia       *CustomMedia
}

// UsesAPIMartBilling includes APIMart connections configured with the generic
// chat protocol. Account endpoints are only available at the official origin.
func UsesAPIMartBilling(provider, baseURL string) bool {
	return (provider == "apimart" || provider == "openai-compatible") &&
		strings.TrimRight(baseURL, "/") == "https://api.apimart.ai/v1"
}

func AllowsCredentiallessDraft(provider, baseURL string) bool {
	return provider == "apimart" && UsesAPIMartBilling(provider, baseURL)
}

func gatewayModelKind(kind string) bool {
	switch kind {
	case "image", "video", "audio", "chat":
		return true
	}
	return false
}

// GatewayDefinitions returns technical channel bindings, including disabled models.
func (s *Directory) GatewayDefinitions(ctx context.Context, ids ...string) ([]PricingDefinition, error) {
	rows := []struct {
		Published
		ConnectionVersion int64
		ConnectionEnabled bool
		NewAPIReceipts    bool `gorm:"column:new_api_receipts"`
		ConnectionName    string
		Provider          string
		BaseURL           string
	}{}
	query := s.DB.WithContext(ctx).Table("published_models m")
	if len(ids) > 0 {
		query = query.Where("m.id IN ?", ids)
	}
	if err := query.
		Select("m.*, c.version AS connection_version, c.enabled AS connection_enabled, " +
			"c.name AS connection_name, c.provider, c.base_url, c.new_api_receipts").
		Joins("JOIN provider_connections c ON c.id=m.connection_id").Where("m.archived_at IS NULL").
		Order("m.sort_order,m.created_at,m.id").Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := []PricingDefinition{}
	for _, r := range rows {
		t, ok := r.Published.definition()
		if !ok || !gatewayModelKind(t.Kind) {
			continue
		}
		def := PricingDefinition{GatewayPricing: r.NewAPIReceipts && t.supportsGatewayPricing(),
			OpenAIImage:    t.Execution != nil && t.Execution.OpenAIImage,
			ChannelVersion: r.Version, ConnectionVersion: r.ConnectionVersion,
			TokenMetering: t.ReportsTokens(), variants: r.UpstreamVariants,
			CustomMedia: r.CustomMedia, ConnectionID: r.ConnectionID,
			ConnectionName: r.ConnectionName, Provider: r.Provider,
			UpstreamModel: t.UpstreamModel, AccountPricing: UsesAPIMartBilling(r.Provider, r.BaseURL),
		}
		enabled := r.Enabled && r.ConnectionEnabled && compatibleChannel(r.Provider, t)
		if t.Kind == "chat" {
			if err := decodeChatConfig(&r.Published); err != nil {
				return nil, err
			}
			var err error
			s, err = s.ForChatRequest(ctx)
			if err != nil {
				return nil, err
			}
			r.ChatConfig.resolveAttachments(*s.chatResources)
			def.Chat = r.ChatConfig
			chat := publicChatModel(r.Published)
			if r.UpstreamModel != nil {
				def.UpstreamModel = *r.UpstreamModel
			}
			def.PublicModel = PublicModel{
				GatewayModelID: r.GatewayModelID, ID: r.ID, Name: r.Name, Revision: chatRevision(r.Published),
				Kind: "chat", Fields: []Field{}, CanGenerate: enabled,
				MaxImages: chat.MaxImages, MaxVideos: chat.MaxVideos,
			}
			out = append(out, def)
			continue
		}
		if err := decodeOverrides(&r.Published); err != nil {
			return nil, err
		}
		m, err := EffectiveModel(t, r.Overrides)
		if err != nil {
			return nil, err
		}
		m.ID, m.Name, m.CanGenerate = r.ID, r.Name, enabled && executable(t)
		applyPricingCapabilities(&m, t)
		m.Description, m.Icon = directMediaPresentation(r.Published, t.ID, m)
		m.GatewayModelID = r.GatewayModelID
		def.PublicModel = m
		out = append(out, def)
	}
	return out, nil
}

func (t Template) supportsGatewayPricing() bool {
	if t.Kind == "chat" {
		return true
	}
	return t.Execution != nil && (t.Execution.SynchronousImage() ||
		t.Execution.Manifest != nil && t.Execution.Manifest.HasGatewayReceipt())
}

// ForParameters fixes the same upstream identifier used by execution before consulting any tariff.
func (m PricingDefinition) ForParameters(params map[string]any) PricingDefinition {
	m.UpstreamModel = m.variants.resolve(m.UpstreamModel, params)
	return m
}

// Token reporting follows the wire protocol, independently of the host used
// for discovery or the currency of a provider's account.
func (t Template) ReportsTokens() bool {
	return t.Kind == "chat" || t.Adapter == "apimart-images" || t.Adapter == "apimart-videos"
}

func (m PricingDefinition) ReportsTokens() bool {
	if m.CustomMedia != nil {
		return m.CustomMedia.ReportsTokenUsage
	}
	return m.Kind == "chat" || m.TokenMetering
}

// Keep the original display identity on direct orders, including after a rename.
func (row Published) DefaultUpstream() string {
	t, _ := row.definition()
	upstream := t.UpstreamModel
	if row.UpstreamModel != nil {
		upstream = *row.UpstreamModel
	}
	return upstream
}

func applyPricingCapabilities(m *PublicModel, t Template) {
	if t.Execution != nil {
		m.PromptLimit = t.Execution.PromptLimit
		m.MinImages = t.Execution.MinImages
		m.MinVideos = t.Execution.MinVideos
		m.InputImageRole = t.Execution.ImageRole
		if t.Execution.ImageField == "first_frame_image" {
			m.InputImageRole = "first_frame"
		}
		m.AudioMode = t.Execution.AudioMode
		m.ImageOperations = t.Execution.ImageOperations
		m.SupportsVoiceCloning = t.Execution.VoiceCloning
		m.MaxImages = t.Execution.MaxImages
		m.MaxVideos = t.Execution.MaxVideos
	}
}

// ChannelDefinition resolves the effective capability revision including DB
// triggers, custom protocols and parameter overrides in the caller's transaction.
func (s *Directory) ChannelDefinition(ctx context.Context, id string) (PricingDefinition, error) {
	defs, err := s.GatewayDefinitions(ctx, id)
	if err != nil {
		return PricingDefinition{}, err
	}
	if len(defs) != 1 {
		return PricingDefinition{}, ErrNotFound
	}
	return defs[0], nil
}

func (s *Directory) LockCatalog() error { return LockCatalogTx(s.DB) }

// Serialize publication with technical edits and procurement changes.
func (s *Directory) LockEndpoint(ctx context.Context, id string) (PricingDefinition, error) {
	var row Published
	if err := ChannelModels(s.DB.WithContext(ctx)).Clauses(clause.Locking{Strength: "UPDATE"}).
		First(&row, "id=?", id).Error; err != nil {
		return PricingDefinition{}, LookupError(err)
	}
	return s.ChannelDefinition(ctx, id)
}

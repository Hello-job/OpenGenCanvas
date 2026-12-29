package gateway

import (
	"context"
	"errors"
	"strings"

	"opengencanvas.local/server/internal/access"
	"opengencanvas.local/server/internal/models"
)

var ErrSupplierUnavailable = errors.New("supplier_price_unavailable")
var ErrProviderCheck = errors.New("provider_catalog_check_failed")

type CatalogProvider struct {
	ID             string         `json:"id"`
	Name           string         `json:"name"`
	Kind           string         `json:"kind"`
	Provider       string         `json:"provider"`
	BaseURL        string         `json:"baseUrl"`
	AccountPricing bool           `json:"accountPricing"`
	CanVerify      bool           `json:"canVerify"`
	Models         []CatalogModel `json:"models"`
}

type CatalogModel struct {
	Key           string             `json:"key"`
	Model         models.PublicModel `json:"model"`
	UpstreamModel string             `json:"upstreamModel"`
	TokenMetering bool               `json:"tokenMetering"`
	Actions       []string           `json:"actions"`
	templateID    string
	chat          *models.ChatConfig
}

func validModelScope(scope models.AdminScope) bool {
	return scope == models.MediaScope || scope == models.AgentScope
}

func (s *Service) ProviderCatalog(
	ctx context.Context, actor string, scope models.AdminScope,
) ([]CatalogProvider, error) {
	if !validModelScope(scope) {
		return nil, models.ErrInvalid
	}
	if err := access.Admin(s.Models.DB.WithContext(ctx), actor); err != nil {
		return nil, err
	}
	return s.catalogProviders(scope), nil
}

func (s *Service) catalogProviders(scope models.AdminScope) []CatalogProvider {
	templates := s.Models.AdminCatalog()
	out := []CatalogProvider{}
	for _, preset := range s.Models.ConnectionPresets() {
		if preset.Kind == "custom" || (scope == models.AgentScope) != (preset.Provider == "openai-compatible") {
			continue
		}
		p := CatalogProvider{
			ID: preset.ID, Name: preset.Name, Kind: preset.Kind, Provider: preset.Provider, BaseURL: preset.BaseURL,
			AccountPricing: models.UsesAPIMartBilling(preset.Provider, preset.BaseURL),
			CanVerify:      s.APIMart != nil,
		}
		p.Models = catalogModels(preset, templates, p.AccountPricing)
		if len(p.Models) > 0 {
			out = append(out, p)
		}
	}
	return out
}

func catalogModels(preset models.ConnectionPreset, templates []models.Template, accountPricing bool) []CatalogModel {
	var out []CatalogModel
	for _, t := range templates {
		if t.Provider != preset.Provider {
			continue
		}
		if t.Kind == "chat" {
			out = append(out, catalogChatModels(preset, t)...)
			continue
		}
		if !t.CanGenerate || t.UpstreamModel == "" {
			continue
		}
		def := models.PricingDefinition{
			PublicModel: t.PublicModel, Provider: preset.Provider, AccountPricing: accountPricing,
			TokenMetering: t.ReportsTokens(),
		}
		out = append(out, CatalogModel{
			Key: t.ID, Model: t.PublicModel, UpstreamModel: t.UpstreamModel, templateID: t.ID,
			TokenMetering: def.ReportsTokens(), Actions: BillableActions(t.PublicModel),
		})
	}
	return out
}

func catalogChatModels(preset models.ConnectionPreset, t models.Template) []CatalogModel {
	out := []CatalogModel{}
	for _, p := range preset.ChatPresets {
		model := t.PublicModel
		model.ID, model.Name, model.CanGenerate = p.ID, p.Name, true
		config := p.Config
		out = append(out, CatalogModel{
			Key: p.ID, Model: model, UpstreamModel: p.ID, templateID: t.ID,
			TokenMetering: true, Actions: BillableActions(model), chat: &config,
		})
	}
	return out
}

func (s *Service) catalogProvider(scope models.AdminScope, id string) (CatalogProvider, error) {
	if validModelScope(scope) {
		for _, p := range s.catalogProviders(scope) {
			if p.ID == id {
				return p, nil
			}
		}
	}
	return CatalogProvider{}, models.ErrInvalid
}

func (p CatalogProvider) model(key string) (CatalogModel, error) {
	for _, m := range p.Models {
		if m.Key == key {
			return m, nil
		}
	}
	return CatalogModel{}, models.ErrInvalid
}

func (p CatalogProvider) runtime(key string) (models.RuntimeConnection, error) {
	key = strings.TrimSpace(key)
	if len(key) < 1 || len(key) > 4096 || strings.ContainsAny(key, "\r\n\x00") {
		return models.RuntimeConnection{}, models.ErrInvalid
	}
	return models.RuntimeConnection{Provider: p.Provider, BaseURL: p.BaseURL, APIKey: key}, nil
}

package gateway

import (
	"context"
	"encoding/json"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/access"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

type SupplierDraftSource struct {
	URL       string          `json:"url"`
	Notes     []string        `json:"notes"`
	Rates     json.RawMessage `json:"rates,omitempty"`
	CheckedAt time.Time       `json:"checkedAt"`
}

type SupplierDraftEstimate struct {
	Formula string        `json:"formula"`
	Cost    SupplierRates `json:"cost"`
}

type SupplierDraftTier struct {
	Settlement   string                 `json:"settlement,omitempty"`
	EstimateCost *SupplierDraftEstimate `json:"estimateCost,omitempty"`
	Action       string                 `json:"action"`
	When         map[string]any         `json:"when"`
	Unit         string                 `json:"unit"`
	Cost         SupplierRates          `json:"cost"`
	Items        []PurchaseItem         `json:"items,omitempty"`
}
type GatewayItem struct {
	ChannelVersion    int64                `json:"channelVersion"`
	ConnectionVersion int64                `json:"connectionVersion"`
	Meters            []metering.Field     `json:"meters,omitempty"`
	DraftCopied       bool                 `json:"draftCopied,omitempty"`
	GatewayPricing    bool                 `json:"gatewayPricing,omitempty"`
	Procurement       *Procurement         `json:"procurement,omitempty"`
	DraftSource       *SupplierDraftSource `json:"draftSource,omitempty"`
	DraftCosts        []SupplierDraftTier  `json:"draftCosts,omitempty"`
	Actions           []string             `json:"actions"`
	Model             models.PublicModel   `json:"model"`
	Enabled           bool                 `json:"enabled"`
	ConnectionID      string               `json:"connectionId"`
	ConnectionName    string               `json:"connectionName"`
	Provider          string               `json:"provider"`
	UpstreamModel     string               `json:"upstreamModel"`
	AccountPricing    bool                 `json:"accountPricing"`
	TokenMetering     bool                 `json:"tokenMetering"`
}

// GatewayCatalog never reads retail listings, price books, wallets or logical routes.
func (s *Service) GatewayCatalog(ctx context.Context, actor string) ([]GatewayItem, error) {
	out := []GatewayItem{}
	err := s.Models.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := access.Admin(tx, actor); err != nil {
			return err
		}
		defs, err := s.Models.WithDB(tx).GatewayDefinitions(ctx)
		if err != nil {
			return err
		}
		out, err = CatalogItems(tx, defs)
		return err
	})
	return out, err
}

func CatalogItems(tx *gorm.DB, defs []models.PricingDefinition) ([]GatewayItem, error) {
	out := make([]GatewayItem, 0, len(defs))
	drafts, err := SupplierDrafts(tx)
	if err != nil {
		return nil, err
	}
	costs, err := allProcurement(tx)
	if err != nil {
		return nil, err
	}
	for _, m := range defs {
		draft := drafts[m.ID]
		if draft.TemplateRevision != m.Revision {
			draft = SupplierCostDraft{}
		}
		out = append(out, GatewayItem{
			ChannelVersion: m.ChannelVersion, ConnectionVersion: m.ConnectionVersion,
			Meters:      ProgramSchema(m).Fields,
			Procurement: costs[m.ID], DraftSource: draft.Source,
			DraftCosts: draft.Tiers, DraftCopied: draft.Copied,
			Model: m.PublicModel, Enabled: m.CanGenerate, Actions: BillableActions(m.PublicModel),
			ConnectionID: m.ConnectionID, ConnectionName: m.ConnectionName, Provider: m.Provider,
			UpstreamModel: m.UpstreamModel, GatewayPricing: m.GatewayPricing,
			AccountPricing: m.AccountPricing, TokenMetering: m.ReportsTokens(),
		})
	}
	return out, nil
}

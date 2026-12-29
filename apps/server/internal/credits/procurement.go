package credits

import (
	"slices"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/storefront"
)

func purchaseItems(in []gateway.PurchaseItem) []ChargeItem {
	if len(in) == 0 {
		return nil
	}
	out := make([]ChargeItem, len(in))
	for i, v := range in {
		out[i] = ChargeItem{Name: v.Name, Meter: v.Meter, Included: v.Included,
			MinOutputSeconds: v.MinOutputSeconds, CostRate: v.CostRate, Currency: v.Currency}
	}
	return out
}

// ProcurementSnapshot is the supplier side of the immutable order record.
// A stale quote retains its source and version for audit, with no usable tiers.
type ProcurementSnapshot struct {
	ID               string           `json:"id"`
	ModelID          string           `json:"modelId"`
	Version          int64            `json:"version"`
	TemplateRevision string           `json:"templateRevision"`
	CreatedBy        string           `json:"createdBy"`
	CreatedAt        time.Time        `json:"createdAt"`
	Tiers            []frozenCostTier `json:"rules"`
}

type frozenCostTier struct {
	Action  string                 `json:"action"`
	When    map[string]any         `json:"when"`
	Unit    string                 `json:"costUnit"`
	Rates   gateway.SupplierRates  `json:"cost"`
	Program *metering.Program      `json:"program,omitempty"`
	Items   []gateway.PurchaseItem `json:"items,omitempty"`
}

func freezeProcurement(p gateway.Procurement, revision string) *ProcurementSnapshot {
	out := &ProcurementSnapshot{ID: p.ID, ModelID: p.ModelID, Version: p.Version, TemplateRevision: p.TemplateRevision,
		CreatedBy: p.CreatedBy, CreatedAt: p.CreatedAt}
	if revision == p.TemplateRevision {
		for _, t := range p.Tiers {
			out.Tiers = append(out.Tiers, frozenCostTier{Action: t.Action, When: t.When,
				Unit: t.Unit, Rates: t.Cost, Program: t.Program, Items: t.Items})
		}
	}
	return out
}

func (p *ProcurementSnapshot) selectTier(action string, params map[string]any, reference bool) *frozenCostTier {
	// The supplier and customer may bill different actions for the same video.
	if action == videoReferenceAction {
		action = "generation"
	}
	if reference && action == "generation" && slices.ContainsFunc(p.Tiers,
		func(t frozenCostTier) bool { return t.Action == videoReferenceAction }) {
		action = videoReferenceAction
	}
	var chosen *frozenCostTier
	for i := range p.Tiers {
		t := &p.Tiers[i]
		if t.Action == action && matchesScope(t.When, params) && (chosen == nil || len(t.When) > len(chosen.When)) {
			chosen = t
		}
	}
	return chosen
}

// The route carries the immutable ID selected at admission, even when a fallback runs after repricing.
func pinnedProcurement(tx *gorm.DB, r storefront.RouteSelection) (*ProcurementSnapshot, error) {
	if r.ProcurementID == "" {
		return nil, nil
	}
	p, err := gateway.PinnedProcurement(tx, r.ProcurementID, r.ChannelModelID)
	if err != nil {
		return nil, err
	}
	return freezeProcurement(p, r.ChannelRevision), nil
}

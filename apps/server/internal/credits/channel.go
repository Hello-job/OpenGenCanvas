package credits

import (
	"encoding/json"
	"strconv"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

// ChannelSnapshot freezes the selected procurement terms for this attempt.
type ChannelSnapshot struct {
	// nil means no video input. Zero means its duration could not be measured.
	ReferenceVideoMS *int64                    `json:"referenceVideoMs,omitempty"`
	Route            storefront.RouteSelection `json:"route"`
	Cost             *ProcurementSnapshot      `json:"cost,omitempty"`
	Supplier         *SupplierMeter            `json:"supplier,omitempty"`
}

func FreezeSelectionTx(tx *gorm.DB, id, revision string, route storefront.RouteSelection) (PriceSnapshot, error) {
	sale, err := freezeSelection(tx, id, revision, route)
	if err != nil {
		return sale, err
	}
	policy, err := readGlobalPolicy(tx, "SHARE")
	if err != nil {
		return sale, err
	}
	sale.Valuation = &policy
	return sale, nil
}

func freezeSelection(tx *gorm.DB, id, revision string,
	route storefront.RouteSelection) (PriceSnapshot, error) {
	if route.ChannelModelID == "" {
		sale, err := FreezePriceTx(tx, id, revision)
		if err != nil || !validID(id) {
			return sale, err
		}
		p, err := gateway.CurrentProcurement(tx, id)
		if err != nil {
			return sale, err
		}
		r, err := directSelection(tx, id, route.UpstreamModel)
		if err != nil {
			return sale, err
		}
		sale.Direct = r
		if r != nil {
			r.ProcurementID = p.ID
			sale.Channel = &ChannelSnapshot{Route: *r}
			if p.ID != "" {
				sale.Channel.Cost = freezeProcurement(p, revision)
			}
		} else if p.ID != "" {
			return sale, ErrConflict
		}
		return sale, nil
	}
	sale, err := FreezePriceTx(tx, route.PriceModelID, route.PriceRevision)
	if err != nil {
		return sale, err
	}
	if sale.Status != "quoted" || sale.Price == nil || sale.Price.ID != route.PriceID {
		return sale, ErrPricing
	}
	cost, err := pinnedProcurement(tx, route)
	if err != nil {
		return sale, err
	}
	sale.Channel = &ChannelSnapshot{Route: route, Cost: cost}
	return sale, nil
}

func (c *ChannelSnapshot) meter(action string, in QuoteInput, refs int) (*SupplierMeter, error) {
	if c.Cost == nil {
		return nil, nil
	}
	if c.ReferenceVideoMS != nil {
		in.referenceMS = *c.ReferenceVideoMS
	}
	tier := c.Cost.selectTier(action, in.Parameters, c.ReferenceVideoMS != nil)
	if tier == nil {
		return nil, nil
	}
	items := purchaseItems(tier.Items)
	if c.ReferenceVideoMS != nil && in.referenceMS == 0 && needsReferenceSeconds(tier.Program, items) {
		return nil, nil
	}
	_, extra, err := itemTotals(items, in, refs)
	// Missing optional procurement inputs leave cost unknown without changing retail admission.
	if err == ErrMetered || err == ErrPricing {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return newSupplierMeter(tier.Unit, tier.Rates, tier.Program, false, in, refs, extra), nil
}

func bindChannel(c *ExecutionCharge, frozen *PriceSnapshot, sample QuoteInput, refs int) error {
	if frozen.Channel == nil {
		return nil
	}
	channel := *frozen.Channel
	if !c.IsBudget {
		meter, err := channel.meter(c.Action, sample, refs)
		if err != nil {
			return err
		}
		channel.Supplier = meter
		frozen.Supplier = meter
	}
	raw, err := json.Marshal(channel)
	if err != nil {
		return err
	}
	data := string(raw)
	if frozen.Direct == nil {
		c.ChannelModelID = &channel.Route.ChannelModelID
	}
	c.ChannelSnapshotJSON = &data
	return nil
}

func saleTerms(rule *Rule) *Rule {
	if rule == nil {
		return nil
	}
	copy := *rule
	copy.Cost = nil
	copy.CostUnit = ""
	copy.Items = nil
	for _, item := range rule.Items {
		if item.SaleRate != "" {
			item.CostRate = ""
			item.Currency = ""
			copy.Items = append(copy.Items, item)
		}
	}
	return &copy
}

// Caller has established that the previous provider did not accept the request.
// Preserve the confirmed quote and atomically install a non-increasing replacement.
func SwitchChannelTx(tx *gorm.DB, business string, route storefront.RouteSelection,
	params map[string]any, prompt string, refs int,
) error {
	c, err := lockedExecution(tx, business)
	if err != nil {
		return err
	}
	if c.ChannelModelID == nil || *c.ChannelModelID == route.ChannelModelID || c.State != "reserved" ||
		(c.UpstreamState != "sent" && c.UpstreamState != "not_sent") || c.SupplierBillJSON != nil {
		return ErrConflict
	}
	var frozen PriceSnapshot
	if json.Unmarshal([]byte(c.PriceSnapshotJSON), &frozen) != nil || frozen.Channel == nil || frozen.Price == nil {
		return ErrConflict
	}
	var count int64
	err = tx.Table("published_models m").Joins("JOIN provider_connections c ON c.id=m.connection_id").
		Joins("JOIN logical_model_routes r ON r.channel_model_id=m.id").
		Joins("JOIN published_models p ON p.id=r.model_id AND p.version=r.version").
		Where("p.id=? AND p.enabled AND p.archived_at IS NULL AND r.enabled", c.ModelID).
		Where("m.id=? AND m.version=? AND m.enabled AND m.archived_at IS NULL",
			route.ChannelModelID, route.ChannelVersion).
		Where("c.enabled AND c.version=?", route.ConnectionVersion).Count(&count).Error
	if err != nil {
		return err
	}
	if count != 1 {
		return ErrConflict
	}
	if _, err := currentGroup(tx, c.ActorID, route.ChannelModelID, frozen.Sales); err != nil {
		if err == ErrForbidden {
			return ErrConflict
		}
		return err
	}
	next, err := freezeSelection(tx, c.ModelID, c.TemplateRevision, route)
	if err != nil {
		return err
	}
	if next.Channel == nil || next.Price == nil {
		return ErrConflict
	}
	sample := QuoteInput{Parameters: params, Prompt: prompt}
	next.Channel.ReferenceVideoMS = frozen.Channel.ReferenceVideoMS
	if ms := next.Channel.ReferenceVideoMS; ms != nil {
		sample.referenceMS = *ms
	}
	price, err := replacementPrice(c, &frozen, next, sample, refs)
	if err != nil {
		return err
	}
	if err := bindChannel(&c, &frozen, sample, refs); err != nil {
		return err
	}
	raw, err := json.Marshal(frozen)
	if err != nil {
		return err
	}
	c.RouteAttempt++
	c.UpstreamState = "not_sent"
	key := "route:" + strconv.Itoa(c.RouteAttempt)
	if enforced(c.Mode) && !frozen.PayPerUse && c.Kind != "agent_model" &&
		c.Amount != nil && price != nil && *price < *c.Amount {
		if *price == 0 {
			_, err = ResolveTx(tx, business, 0)
		} else {
			err = resizeHold(tx, c, *price, key+":"+business, "换线释放差额")
		}
		if err != nil {
			return err
		}
	}
	return updateExecution(tx, &c, key, "channel_changed", c.ActorID, "", map[string]any{
		"channel_model_id": route.ChannelModelID, "channel_snapshot": *c.ChannelSnapshotJSON,
		"price_snapshot": string(raw), "price_revision_id": next.Price.ID, "amount": price,
		"route_attempt": c.RouteAttempt, "upstream_state": c.UpstreamState,
	})
}

func directSelection(tx *gorm.DB, id, actual string) (*storefront.RouteSelection, error) {
	var row struct {
		models.Published
		ChannelName string
	}
	q := tx.Table("published_models m").Select("m.*,c.name AS channel_name").
		Joins("JOIN provider_connections c ON c.id=m.connection_id").Where("m.id=?", id).Scan(&row)
	if q.Error != nil || q.RowsAffected == 0 {
		return nil, q.Error
	}
	route := storefront.RouteSelection{ChannelModelID: row.ID, ChannelName: row.ChannelName,
		UpstreamModel: row.DefaultUpstream()}
	if actual != "" {
		route.UpstreamModel = actual
	}
	return &route, nil
}

package storefront

import (
	"context"
	"encoding/json"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/sales"
)

type CatalogPrices func(*gorm.DB, *sales.Group, map[string]json.RawMessage) (map[string][]models.PublicPrice, error)
type catalogPricesKey struct{}

func WithCatalogPrices(ctx context.Context, fn CatalogPrices) context.Context {
	return context.WithValue(ctx, catalogPricesKey{}, fn)
}

func (c *routeCatalog) retail(ctx context.Context, db *gorm.DB) error {
	fn, _ := ctx.Value(catalogPricesKey{}).(CatalogPrices)
	if fn == nil || c.group == nil {
		return nil
	}
	raw := map[string]json.RawMessage{}
	for id, p := range c.prices {
		raw[id] = p.Rules
	}
	prices, err := fn(db.WithContext(ctx), c.group, raw)
	if err != nil {
		return err
	}
	for id, tiers := range prices {
		p := c.prices[id]
		if len(p.parsed) != len(tiers) {
			return models.ErrInvalid
		}
		for i := range tiers {
			if tiers[i].Unit != "" {
				tiers[i].Shadow = !c.enforced
				p.parsed[i].tier = &tiers[i]
			}
		}
	}
	return nil
}

func (p routeTariff) withGroup(g *sales.Group) routeTariff {
	p.parsed = p.coverageRules()
	if g == nil {
		return p
	}
	rates := g.Rates(p.ModelID)
	for i := range p.parsed {
		r := &p.parsed[i]
		currency := ""
		if r.Sale != nil {
			currency = r.Sale.Rates.Currency
		}
		if r.Settlement == "new_api_quota" && r.GatewayFixedRate == "" {
			currency = "USD"
		}
		missing := func(unit string) bool {
			return unit == "USD" && rates.PointsPerUSD == "" || unit == "CNY" && rates.PointsPerCNY == ""
		}
		if missing(currency) {
			r.blocked = "销售组缺少 " + currency + " 兑换比例"
			continue
		}
		for _, item := range r.Items {
			if item.SaleMoney != nil && missing(item.SaleMoney.Currency) {
				r.blocked = "销售组缺少 " + item.SaleMoney.Currency + " 兑换比例"
				break
			}
		}
	}
	return p
}

type retailSet struct {
	tiers []models.PublicPrice
	seen  map[*models.PublicPrice]bool
}

func (s *retailSet) add(r *coverageRule) {
	if r == nil || r.tier == nil || s.seen[r.tier] {
		return
	}
	if s.seen == nil {
		s.seen = map[*models.PublicPrice]bool{}
	}
	s.seen[r.tier] = true
	s.tiers = append(s.tiers, *r.tier)
}
func (m LogicalModel) chatPrices(c routeCatalog, byID map[string]models.ChatModel, action string) []models.PublicPrice {
	var out retailSet
	for _, r := range m.Routes {
		d := c.channels[r.ChannelModelID]
		if _, ok := byID[d.ID]; !ok || !m.liveChatSource(c, r, action) {
			continue
		}
		owner, _ := m.priceOwner(d)
		out.add(c.prices[owner].selectedRule("chat", models.RouteIntent{Action: action}))
	}
	return out.tiers
}

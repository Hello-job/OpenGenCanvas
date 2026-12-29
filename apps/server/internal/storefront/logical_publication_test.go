package storefront

import (
	"encoding/json"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestLogicalPublicationCoverageAndLiveProjection(t *testing.T) {
	c := routeCatalog{channels: map[string]models.PricingDefinition{}, prices: map[string]routeTariff{}}
	m := LogicalModel{ID: "product", Enabled: true, PricePolicy: "channel"}
	add := func(id, size, ratio string, images int) {
		field := func(key, v string) models.Field {
			return models.Field{Key: key, Kind: "choices", Default: v, Options: []models.Option{{Value: v, Label: v}}}
		}
		d := models.PublicModel{ID: id, Kind: "image", Revision: "v1", CanGenerate: true,
			Fields: []models.Field{field("size", size), field("ratio", ratio)}, MinImages: images, MaxImages: images}
		c.channels[id] = models.PricingDefinition{PublicModel: d}
		c.prices[id] = routeTariff{ModelID: id, ID: id, TemplateRevision: "v1",
			Rules: json.RawMessage(`[{"unit":"request"}]`)}
		m.Routes = append(m.Routes, LogicalRoute{ChannelModelID: id, Enabled: true, Weight: 1})
	}
	add("a", "1K", "wide", 0)
	add("b", "4K", "square", 1)
	low := map[string]any{"size": "1K", "ratio": "wide"}
	high := map[string]any{"size": "4K", "ratio": "square"}
	mixed := map[string]any{"size": "4K", "ratio": "wide"}
	m.Overrides = map[string]models.ParameterOverride{"size": {Default: "4K"}}
	if err := m.prepare(c); err == nil {
		t.Fatal("unroutable default accepted")
	}
	m.Overrides["ratio"] = models.ParameterOverride{Default: "square"}
	if err := m.prepare(c); err != nil {
		t.Fatal(err)
	}
	if !m.Model.SupportsSelection(low, 0, 0) || !m.Model.SupportsSelection(high, 1, 0) ||
		m.Model.SupportsSelection(high, 0, 0) || m.Model.SupportsSelection(mixed, 1, 0) {
		t.Fatal(m.Model)
	}
	delete(c.prices, "b")
	live, ok := m.liveMedia(c)
	if !ok || live.MaxImages != 0 || live.Fields[0].Default != "1K" || len(live.Fields[0].Options) != 1 ||
		live.SupportsSelection(high, 1, 0) || !live.SupportsSelection(low, 0, 0) {
		t.Fatal(live)
	}
	if m.Model.Fields[0].Default != "4K" {
		t.Fatal("rewrote stored contract")
	}
	if err := m.prepare(c); err == nil || !strings.Contains(err.Error(), "4K") {
		t.Fatal("missing price gap", err)
	}
	m.Overrides = map[string]models.ParameterOverride{"size": {Allowed: []any{"1K"}}, "ratio": {Allowed: []any{"wide"}}}
	if err := m.prepare(c); err != nil {
		t.Fatal(err)
	}
	m.Overrides["size"] = models.ParameterOverride{Allowed: []any{"8K"}}
	if err := m.prepare(c); err == nil {
		t.Fatal("invented capability")
	}
}

func TestLogicalRangeCoverageAndMetering(t *testing.T) {
	lo, hi, step := 0., 1e6, 1.
	d := models.PricingDefinition{PublicModel: models.PublicModel{ID: "d",
		Revision: "r", Kind: "image", CanGenerate: true,
		Fields: []models.Field{{Key: "seed", Kind: "range", Min: &lo, Max: &hi, Step: &step, Default: 500.}}}}
	m := directProduct(d.PublicModel)
	m.Enabled = true
	p := routeTariff{ID: "p", ModelID: "d", TemplateRevision: "r", Rules: json.RawMessage(
		`[{"unit":"request"},{"unit":"token","reserve":"10","when":{"seed":912345}}]`)}
	c := routeCatalog{channels: map[string]models.PricingDefinition{"d": d}, prices: map[string]routeTariff{"d": p}}
	if err := m.prepare(c); err == nil || !strings.Contains(err.Error(), "912345") {
		t.Fatal("missed exact point", err)
	}
	live, ok := m.liveMedia(c)
	if !ok || live.SupportsSelection(map[string]any{"seed": 912345.}, 0, 0) ||
		!live.SupportsSelection(map[string]any{"seed": 912344.}, 0, 0) ||
		!live.SupportsSelection(map[string]any{"seed": 912346.}, 0, 0) {
		t.Fatal(live)
	}
	d.CustomMedia = &models.CustomMedia{ReportsTokenUsage: true}
	c.channels["d"] = d
	if err := m.prepare(c); err != nil {
		t.Fatal(err)
	}
	p.Rules = json.RawMessage(`[{"action":"compaction"}]`)
	d.Kind = "chat"
	if p.coverageError(d, models.RouteIntent{}) == "" {
		t.Fatal("missing inference price accepted")
	}
	p.Rules = json.RawMessage(`[{"action":"inference","settlement":"new_api_quota"}]`)
	if p.coverageError(d, models.RouteIntent{}) == "" {
		t.Fatal("missing receipt accepted")
	}
	fixed := p
	fixed.Rules = json.RawMessage(`[{"action":"inference","settlement":"new_api_quota","gatewayFixedRate":"0"}]`)
	if reason := fixed.coverageError(d, models.RouteIntent{}); reason != "" {
		t.Fatal(reason)
	}
	d.GatewayPricing = true
	if reason := p.coverageError(d, models.RouteIntent{}); reason != "" {
		t.Fatal(reason)
	}
	p.ModelID = "product"
	if p.coverageError(d, models.RouteIntent{}) == "" {
		t.Fatal("receipt accepted for unified product")
	}
}

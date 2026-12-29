package storefront

import (
	"encoding/json"
	"reflect"
	"strconv"
	"testing"

	"opengencanvas.local/server/internal/models"
)

func TestLogicalRoutingFiltersBeforeWeighting(t *testing.T) {
	c := routeCatalog{channels: map[string]models.PricingDefinition{}, prices: map[string]routeTariff{}}
	m := LogicalModel{ID: "logical", Name: "Auto", PricePolicy: "channel", Enabled: true, Version: 1}
	add := func(id, size string, priority, weight int) {
		field := models.Field{Key: "size", Kind: "choices", Default: size,
			Options: []models.Option{{Value: size, Label: size}}}
		c.channels[id] = models.PricingDefinition{PublicModel: models.PublicModel{ID: id, Kind: "image", Revision: "r",
			CanGenerate: true, Fields: []models.Field{field}, MaxImages: 1}}
		c.prices[id] = routeTariff{ID: id, TemplateRevision: "r", Rules: json.RawMessage(`[{"when":{}}]`)}
		m.Routes = append(m.Routes, LogicalRoute{ChannelModelID: id, Enabled: true, Priority: priority, Weight: weight})
	}
	add("low", "small", 1, 1000)
	add("a", "small", 2, 1)
	add("b", "small", 2, 3)
	add("large", "large", 3, 1)
	add("unpriced", "small", 4, 1)
	delete(c.prices, "unpriced")
	if err := m.prepare(c); err != nil {
		t.Fatal(err)
	}
	pick := func(seed, size string, images int) string {
		selected := ""
		in := models.RouteIntent{Parameters: map[string]any{"size": size}, Seed: seed, Images: images}
		for _, r := range m.decisions(c, in) {
			if r.Selected {
				if selected != "" || !r.Eligible {
					t.Fatal("invalid selection")
				}
				selected = r.ChannelModelID
			}
		}
		return selected
	}
	if pick("u", "large", 0) != "large" || pick("u", "small", 2) != "" {
		t.Fatal("unsupported combination selected")
	}
	hits := 0
	for i := 0; i < 1000; i++ {
		seed := strconv.Itoa(i)
		id := pick(seed, "small", 0)
		if id != pick(seed, "small", 0) || id != "a" && id != "b" {
			t.Fatal("unstable or ineligible route", id)
		}
		if id == "b" {
			hits++
		}
	}
	if hits < 690 || hits > 810 {
		t.Fatal("unexpected weighted distribution", hits)
	}

	in := models.RouteIntent{Parameters: map[string]any{"size": "small"}, Seed: "same"}
	stable := m.decisions(c, in)
	in.RequestID = "other"
	if !reflect.DeepEqual(stable, m.decisions(c, in)) {
		t.Fatal("stable route varied by request")
	}
	m.RoutingMode = "request"
	hits = 0
	for i := 0; i < 1000; i++ {
		in.RequestID = strconv.Itoa(i)
		decisions := m.decisions(c, in)
		if !reflect.DeepEqual(decisions, m.decisions(c, in)) {
			t.Fatal("request not reproducible")
		}
		for _, d := range decisions {
			if d.ChannelModelID == "low" && d.Rank != 3 {
				t.Fatal("priority bypassed")
			}
			if d.Selected && d.ChannelModelID == "b" {
				hits++
			}
		}
	}
	if hits < 690 || hits > 810 {
		t.Fatal("per-request distribution", hits)
	}
	d := c.channels["a"]
	d.PromptLimit = 2
	c.channels["a"] = d
	in.PromptLength = 3
	for _, row := range m.decisions(c, in) {
		if row.ChannelModelID == "a" && (row.Eligible || row.Rank != 0 || row.Reason != "提示词超出渠道上限") {
			t.Fatal("prompt not checked")
		}
	}
}

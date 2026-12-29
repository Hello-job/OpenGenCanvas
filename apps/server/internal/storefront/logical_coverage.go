package storefront

import (
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"slices"

	"opengencanvas.local/server/internal/models"
)

type coverageRule struct {
	Items   []struct{ SaleMoney *struct{ Currency string } }
	tier    *models.PublicPrice
	blocked string
	Sale    *struct{ Rates struct{ Currency string } }

	Action, Unit, Reserve, Settlement, GatewayFixedRate string
	When                                                map[string]any
}

func (p routeTariff) coverageRules() []coverageRule {
	if p.parsed != nil {
		return p.parsed
	}
	var rules []coverageRule
	if json.Unmarshal(p.Rules, &rules) != nil {
		return nil
	}
	return rules
}

func matchesFields(when, params map[string]any) bool {
	for k, v := range when {
		if !reflect.DeepEqual(params[k], v) {
			return false
		}
	}
	return true
}

func (p routeTariff) coverageError(d models.PricingDefinition, in models.RouteIntent) string {
	if in.Action == "voice_clone" && !d.SupportsVoiceCloning {
		return "渠道不支持声音复刻"
	}
	if d.Kind == "image" && in.Action != "" && in.Action != "generation" &&
		!slices.Contains(d.ImageOperations, in.Action) {
		return "渠道不支持此图片操作"
	}
	selected := p.selectedRule(d.Kind, in)
	if selected == nil {
		return "缺少对应价格档位"
	}
	if selected.blocked != "" {
		return selected.blocked
	}
	if selected.Settlement == "new_api_quota" &&
		(p.ModelID != d.ID || selected.GatewayFixedRate == "" && !d.GatewayPricing) {
		return "渠道不支持按 New API 回执结算"
	}
	if selected.Unit == "token" && selected.Settlement != "new_api_quota" {
		if !d.ReportsTokens() {
			return "渠道不支持用量回传"
		}
		if d.Kind != "chat" && selected.Reserve == "" {
			return "缺少按量预占上限"
		}
	}
	if selected.Settlement == "apimart_billed_usd" && !d.AccountPricing {
		return "渠道不支持该账单回执"
	}
	return ""
}

type coverageSource struct {
	d        models.PricingDefinition
	r        LogicalRoute
	price    routeTariff
	revision string
}

func (m LogicalModel) sources(c routeCatalog, live bool) []coverageSource {
	var sources []coverageSource
	for _, r := range m.Routes {
		d, ok := c.channels[r.ChannelModelID]
		if !ok || !r.Enabled || !compatibleRanges(m.Model, d.PublicModel) {
			continue
		}
		owner, revision := m.priceOwner(d)
		price := c.prices[owner]
		price.parsed = price.coverageRules()
		if live && !c.healthy(d) {
			d.CanGenerate = false
		}
		sources = append(sources, coverageSource{d, r, price, revision})
	}
	return sources
}

type coverageReport struct {
	retail   retailSet
	variants []models.SelectionVariant
	fallback map[string]any
	defaults bool
	gap      string
}

func (r *coverageReport) record(model models.PublicModel, sources []coverageSource, in models.RouteIntent,
	fields map[string]models.ParameterOverride) {
	if !model.SupportsSelection(in.Parameters, in.Images, in.Videos) {
		return
	}
	accepted := false
	structural := len(model.Variants) > 0
	reason := "没有可用线路"
	for _, s := range sources {
		if !s.d.SupportsSelection(in.Parameters, in.Images, in.Videos) {
			continue
		}
		structural = true
		reason = routeExclusion(s.r, s.d, s.price, s.revision, in)
		if reason != "" {
			continue
		}
		r.retail.add(s.price.selectedRule(s.d.Kind, in))
		if accepted {
			continue
		}
		accepted = true
		r.variants = append(r.variants, models.SelectionVariant{Images: in.Images, Videos: in.Videos,
			Fields: maps.Clone(fields)})
		defaults := true
		for _, f := range model.Fields {
			if !reflect.DeepEqual(in.Parameters[f.Key], f.Default) {
				defaults = false
				break
			}
		}
		if r.fallback == nil || defaults {
			r.fallback = maps.Clone(in.Parameters)
		}
		r.defaults = r.defaults || defaults
	}
	if !accepted && structural && r.gap == "" {
		params, _ := json.Marshal(in.Parameters)
		r.gap = fmt.Sprintf("%s（%s，图片 %d，视频 %d）", reason, params, in.Images, in.Videos)
	}
}

func (m LogicalModel) coverage(c routeCatalog, live bool) (coverageReport, error) {
	sources := m.sources(c, live)
	model := m.Model
	// Chat publishes the common input limits separately. Its mandatory action is inference.
	if model.Kind == "chat" {
		model.MaxImages = 0
		model.MaxVideos = 0
	}
	parts, err := partitionFields(model, sources)
	if err != nil {
		return coverageReport{}, err
	}
	var report coverageReport
	fields := map[string]models.ParameterOverride{}
	in := models.RouteIntent{Parameters: map[string]any{}}
	var visit func(int)
	visit = func(i int) {
		if i < len(parts) {
			key := model.Fields[i].Key
			for _, p := range parts[i] {
				in.Parameters[key] = p.sample
				if len(parts[i]) > 1 {
					fields[key] = p.bounds
				}
				visit(i + 1)
			}
			return
		}
		for in.Images = model.MinImages; in.Images <= model.MaxImages; in.Images++ {
			for in.Videos = model.MinVideos; in.Videos <= model.MaxVideos; in.Videos++ {
				report.record(model, sources, in, fields)
			}
		}
	}
	visit(0)
	return report, nil
}

func (p routeTariff) selectedRule(kind string, in models.RouteIntent) *coverageRule {
	rules := p.coverageRules()
	action := p.routingAction(kind, in)
	var selected *coverageRule
	for i, r := range rules {
		if r.Action == "" {
			r.Action = "generation"
			if kind == "chat" {
				r.Action = "inference"
			}
		}
		if r.Action == action && matchesFields(r.When, in.Parameters) &&
			(selected == nil || len(r.When) > len(selected.When)) {
			selected = &rules[i]
		}
	}
	return selected
}

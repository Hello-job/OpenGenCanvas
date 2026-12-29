package storefront

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
)

type routeTariff struct {
	parsed                        []coverageRule
	ModelID, ID, TemplateRevision string
	Rules                         json.RawMessage
}

type routeCatalog struct {
	group       *sales.Group
	enforced    bool
	blocks      platform.RouteBlocks
	procurement map[string]string
	channels    map[string]models.PricingDefinition
	prices      map[string]routeTariff
}

func (s *Service) routeCatalog(ctx context.Context, ids ...string) (routeCatalog, error) {
	c := routeCatalog{channels: map[string]models.PricingDefinition{}, prices: map[string]routeTariff{}}
	group, err := sales.Current(ctx, s.DB)
	if err != nil {
		return c, err
	}
	c.group = group
	blocks, err := platform.ActiveRouteBlocks(s.DB.WithContext(ctx))
	if err != nil {
		return c, err
	}
	c.blocks = blocks
	defs, err := s.GatewayDefinitions(ctx, ids...)
	if err != nil {
		return c, err
	}
	for _, d := range defs {
		c.channels[d.ID] = d
	}
	var prices []routeTariff
	books := s.DB.WithContext(ctx).Table("model_price_books b")
	if len(ids) > 0 {
		books = books.Where("b.model_id IN ?", ids)
	}
	err = books.Select("p.model_id,p.id,p.template_revision,p.rules").
		Joins("JOIN model_price_revisions p ON b.revision_id=p.id AND b.model_id=p.model_id").Scan(&prices).Error
	for _, p := range prices {
		c.prices[p.ModelID] = p.withGroup(group)
	}
	if err != nil {
		return c, err
	}
	c.procurement, err = gateway.ProcurementIDs(s.DB.WithContext(ctx), ids)
	return c, err
}

func mergeCapabilities(specs []models.PublicModel) (models.PublicModel, error) {
	model := specs[0]
	model.Fields = slices.Clone(model.Fields)
	if model.Fields == nil {
		model.Fields = []models.Field{}
	}
	for _, other := range specs[1:] {
		if model.Kind != other.Kind || model.AudioMode != other.AudioMode || model.AvatarMode != other.AvatarMode ||
			model.InputImageRole != other.InputImageRole || len(model.Fields) != len(other.Fields) {
			return models.PublicModel{}, models.ErrInvalid
		}
		if err := mergeFields(model, other); err != nil {
			return models.PublicModel{}, err
		}
		if !reflect.DeepEqual(model.Rules, other.Rules) {
			model.Rules = nil
		}
		model.MinImages = min(model.MinImages, other.MinImages)
		model.MinVideos = min(model.MinVideos, other.MinVideos)
		model.MaxImages = max(model.MaxImages, other.MaxImages)
		model.MaxVideos = max(model.MaxVideos, other.MaxVideos)
		model.SupportsAudioReference = model.SupportsAudioReference || other.SupportsAudioReference
		model.PromptLimit = min(model.PromptLimit, other.PromptLimit)
		model.MaxCanvasOutputs = min(model.MaxCanvasOutputs, other.MaxCanvasOutputs)
		model.SupportsVoiceCloning = model.SupportsVoiceCloning && other.SupportsVoiceCloning
		model.SupportsVoiceLibrary = model.SupportsVoiceLibrary && other.SupportsVoiceLibrary
		model.SupportsVideoRetake = model.SupportsVideoRetake && other.SupportsVideoRetake
		model.ImageOperations = slices.DeleteFunc(slices.Clone(model.ImageOperations), func(op string) bool {
			return !slices.Contains(other.ImageOperations, op)
		})
	}
	return model, nil
}

func (m LogicalModel) priceOwner(d models.PricingDefinition) (string, string) {
	if m.PricePolicy == "channel" {
		return d.ID, d.Revision
	}
	return m.ID, m.Revision
}

func (m LogicalModel) available(c routeCatalog) bool {
	for _, r := range m.Routes {
		d := c.channels[r.ChannelModelID]
		id, revision := m.priceOwner(d)
		if r.Enabled && d.CanGenerate && c.prices[id].TemplateRevision == revision {
			return true
		}
	}
	return false
}

// A displayed selection pins its eligible channels and prices. A changed price or
// connection requires a fresh selection before another billable submission.
func (m LogicalModel) publicRevision(c routeCatalog) string {
	versions := []any{m.ID, m.Version, c.prices[m.ID].ID}
	for _, r := range m.Routes {
		d := c.channels[r.ChannelModelID]
		versions = append(versions, r.ChannelModelID, d.CanGenerate, d.Revision, d.ConnectionVersion, c.prices[d.ID].ID)
	}
	return "logical-" + models.Fingerprint(versions)
}

type enforcedCatalogKey struct{}

// EnforcedCatalog simulates the stricter public listing without mutating runtime policy.
func EnforcedCatalog(ctx context.Context) context.Context {
	return context.WithValue(ctx, enforcedCatalogKey{}, true)
}

func (s *Service) activeLogical(ctx context.Context) ([]LogicalModel, routeCatalog, error) {
	rows, err := s.LogicalModels(ctx)
	if err != nil {
		return nil, routeCatalog{}, err
	}
	policy, err := platform.Read(s.DB.WithContext(ctx))
	if err != nil {
		return nil, routeCatalog{}, err
	}
	enforced := policy.Policy.CreditBillingMode == platform.CreditBillingEnforced ||
		ctx.Value(enforcedCatalogKey{}) == true
	c, err := s.routeCatalog(ctx)
	c.enforced = enforced
	if err != nil {
		return nil, c, err
	}
	if err := c.retail(ctx, s.DB); err != nil {
		return nil, c, err
	}
	return slices.DeleteFunc(rows, func(m LogicalModel) bool { return !m.Enabled || !m.available(c) }), c, nil
}

func directProduct(model models.PublicModel) LogicalModel {
	return LogicalModel{Model: model, PricePolicy: "channel",
		Routes: []LogicalRoute{{ChannelModelID: model.ID, Enabled: true, Weight: 1}}}
}

func (s *Service) publicModels(ctx context.Context, avatar bool) ([]models.PublicModel, error) {
	channels, err := s.MediaChannels(ctx, avatar)
	if err != nil || !s.Configured() {
		return channels, err
	}
	rows, c, err := s.activeLogical(ctx)
	if err != nil {
		return nil, err
	}
	listings, err := All(s.DB.WithContext(ctx))
	if err != nil {
		return nil, err
	}
	visible := channels[:0]
	for _, d := range channels {
		channel := c.channels[d.ID]
		if !listings[d.ID].Enabled || c.prices[d.ID].TemplateRevision != d.Revision || !c.healthy(channel) {
			continue
		}
		if c.enforced {
			projected, ok := directProduct(d).liveMedia(c)
			if !ok {
				continue
			}
			d = projected
		} else if projected, ok := directProduct(d).liveMedia(c); ok {
			d.PriceTiers = projected.PriceTiers
		}
		visible = append(visible, d)
	}
	channels = visible
	eligible := map[string][]string{}
	for _, m := range rows {
		if m.Model.Kind == "chat" || (m.Model.AvatarMode != "") != avatar {
			continue
		}
		model, ok := m.liveMedia(c)
		if !ok {
			continue
		}

		model.Revision = m.publicRevision(c)
		channels = append(channels, model)
		for _, route := range m.sources(c, true) {
			eligible[model.ID] = append(eligible[model.ID], route.d.ID)
		}
	}
	if !models.PublicAvailabilityRequested(ctx) {
		return channels, nil
	}
	stats, err := s.PublicRouteStats(ctx, eligible, models.SliceModelIDs(channels))
	for i := range channels {
		channels[i].Availability = stats[channels[i].ID]
	}
	return channels, err
}

func (s *Service) publicChat(ctx context.Context, scope, action string) ([]models.ChatModel, error) {
	s, err := s.forChatRequest(ctx)
	if err != nil {
		return nil, err
	}
	all, err := s.ChatChannels(ctx, scope)
	if err != nil {
		return nil, err
	}
	rows, c, err := s.activeLogical(ctx)
	if err != nil {
		return nil, err
	}
	listings, err := All(s.DB.WithContext(ctx))
	if err != nil {
		return nil, err
	}
	out := []models.ChatModel{}
	eligible := map[string][]string{}
	byID := map[string]models.ChatModel{}
	for _, item := range all {
		byID[item.ID] = item
		d := c.channels[item.ID]
		direct := directProduct(d.PublicModel)
		if listings[item.ID].Enabled && c.prices[d.ID].TemplateRevision == item.Revision &&
			direct.liveChatSource(c, direct.Routes[0], action) {
			item.PriceTiers = direct.chatPrices(c, byID, action)
			out = append(out, item)
		}
	}
	for _, m := range rows {
		if m.Model.Kind != "chat" {
			continue
		}
		model, ok := m.chatCapabilities(c, byID, action)
		if ok {
			out = append(out, model)
			for _, route := range m.Routes {
				if m.liveChatSource(c, route, action) {
					eligible[model.ID] = append(eligible[model.ID], route.ChannelModelID)
				}
			}
		}
	}
	if !models.PublicAvailabilityRequested(ctx) {
		return out, nil
	}
	stats, err := s.PublicRouteStats(ctx, eligible, models.SliceChatIDs(out))
	for i := range out {
		out[i].Availability = stats[out[i].ID]
	}
	return out, err
}

func (m LogicalModel) chatCapabilities(c routeCatalog, byID map[string]models.ChatModel,
	action string) (models.ChatModel, bool) {
	var model models.ChatModel
	for _, r := range m.Routes {
		if !m.liveChatSource(c, r, action) {
			continue
		}
		next, ok := byID[r.ChannelModelID]
		if !ok {
			continue
		}
		if model.ID == "" {
			model = next
			model.AllowedReasoningEfforts = slices.Clone(next.AllowedReasoningEfforts)
			continue
		}
		model.MaxImages = max(model.MaxImages, next.MaxImages)
		model.DocumentLimits.Count = max(model.DocumentLimits.Count, next.DocumentLimits.Count)
		model.DocumentLimits.SingleMB = max(model.DocumentLimits.SingleMB, next.DocumentLimits.SingleMB)
		model.DocumentLimits.TotalMB = max(model.DocumentLimits.TotalMB, next.DocumentLimits.TotalMB)
		model.MaxVideos = max(model.MaxVideos, next.MaxVideos)
		model.SupportsImages = model.SupportsImages || next.SupportsImages
		model.SupportsVideos = model.SupportsVideos || next.SupportsVideos
		for _, effort := range next.AllowedReasoningEfforts {
			if !slices.Contains(model.AllowedReasoningEfforts, effort) {
				model.AllowedReasoningEfforts = append(model.AllowedReasoningEfforts, effort)
			}
		}
		if model.ReasoningEffort != next.ReasoningEffort {
			model.ReasoningEffort = "provider-default"
		}
	}
	if model.ID == "" {
		return model, false
	}
	model.PriceTiers = m.chatPrices(c, byID, action)
	model.ID, model.Name, model.Revision = m.ID, m.Name, m.publicRevision(c)

	model.Icon, model.Description = m.Model.Icon, m.Model.Description
	model.GatewayModelID = ""
	model.Selection, model.ChannelLabel, model.Tags = "logical", "", nil
	return model, true
}

func mergeFields(model, other models.PublicModel) error {
	for i := range model.Fields {
		f := &model.Fields[i]
		j := slices.IndexFunc(other.Fields, func(candidate models.Field) bool {
			return candidate.Key == f.Key && candidate.Kind == f.Kind
		})
		if j < 0 {
			return models.ErrInvalid
		}
		next := other.Fields[j]
		if f.Kind == "range" {
			if !compatibleRange(*f, next) {
				return models.ErrInvalid
			}
			lo, hi := min(*f.Min, *next.Min), max(*f.Max, *next.Max)
			f.Min, f.Max = &lo, &hi
		}
		for _, o := range next.Options {
			if !slices.ContainsFunc(f.Options,
				func(v models.Option) bool { return reflect.DeepEqual(v.Value, o.Value) }) {
				f.Options = append(slices.Clip(f.Options), o)
			}
		}
	}
	return nil
}

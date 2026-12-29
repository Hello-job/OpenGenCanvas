package storefront

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"reflect"
	"slices"
	"strings"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

// RouteSelection is persisted only in internal execution and accounting snapshots.
type RouteSelection struct {
	ProcurementID                                                string
	ChannelModelID, ChannelRevision, PriceModelID, PriceRevision string
	ChannelName, UpstreamModel, PriceID                          string
	ChannelVersion, ConnectionVersion                            int64
}

type RouteDecision struct {
	UpstreamModel    string                   `json:"upstreamModel,omitempty"`
	Definition       models.PricingDefinition `json:"-"`
	ChannelModelID   string                   `json:"channelModelId"`
	Eligible         bool                     `json:"eligible"`
	Reason           string                   `json:"reason"`
	Selected         bool                     `json:"selected"`
	PriceModelID     string                   `json:"priceModelId"`
	Route            RouteSelection           `json:"-"`
	Rank             int                      `json:"rank"`
	Block            *platform.RouteBlock     `json:"block,omitempty"`
	PricingAction    string                   `json:"pricingAction"`
	priority, weight int
}

func (s *Service) logical(ctx context.Context, id string) (LogicalModel, routeCatalog, error) {
	if !models.ValidID(id) {
		return LogicalModel{}, routeCatalog{}, models.ErrInvalid
	}
	if err := models.LockCatalogTx(s.DB.WithContext(ctx)); err != nil {
		return LogicalModel{}, routeCatalog{}, err
	}
	rows, err := s.logicalModels(ctx, id)
	if err != nil {
		return LogicalModel{}, routeCatalog{}, err
	}
	for _, m := range rows {
		if m.ID == id {
			ids := []string{id}
			for _, route := range m.Routes {
				ids = append(ids, route.ChannelModelID)
			}
			c, e := s.routeCatalog(ctx, ids...)
			return m, c, e
		}
	}
	return LogicalModel{}, routeCatalog{}, models.ErrNotFound
}

func (s *Service) SimulateVersion(ctx context.Context, id string, in models.RouteIntent, version int64) (
	[]RouteDecision, error) {
	if in.Images < 0 || in.Videos < 0 || in.Audios < 0 || in.Audios > 1 ||
		in.PromptLength < 0 || len(in.Seed) > 200 || len(in.RequestID) > 180 ||
		len(in.ReasoningEffort) > 32 || !slices.Contains([]string{"", "agent", "script"}, in.ChatScope) {
		return nil, models.ErrInvalid
	}
	m, c, err := s.logical(ctx, id)
	if err != nil {
		return nil, err
	}
	if version != 0 && m.Version != version {
		return nil, models.ErrConflict
	}
	return m.decisions(c, in), nil
}

func (m LogicalModel) decisions(c routeCatalog, in models.RouteIntent) []RouteDecision {
	rows := make([]RouteDecision, 0, len(m.Routes))
	if m.Model.Kind == "chat" && len(in.Parameters) == 0 {
		in.Parameters = nil
	}
	for _, r := range m.Routes {
		d := c.channels[r.ChannelModelID]
		owner, revision := m.priceOwner(d)
		price := c.prices[owner]
		d = d.ForParameters(in.Parameters)
		choice := RouteSelection{ChannelModelID: d.ID, ChannelRevision: d.Revision,
			ChannelVersion: d.ChannelVersion, ConnectionVersion: d.ConnectionVersion,
			PriceModelID: owner, PriceRevision: revision, PriceID: price.ID,
			ProcurementID: c.procurement[d.ID],
			ChannelName:   d.ConnectionName, UpstreamModel: d.UpstreamModel}
		reason := routeExclusion(r, d, price, revision, in)
		if !c.group.Allows(d.ConnectionID) {
			reason = "销售组不可用"
		}
		if reason == "" && d.Kind != "chat" && (!compatibleRanges(m.Model, d.PublicModel) ||
			!m.Model.SupportsSelection(in.Parameters, in.Images, in.Videos)) {
			reason = "超出前台模型规格"
		}
		row := RouteDecision{UpstreamModel: choice.UpstreamModel,
			ChannelModelID: r.ChannelModelID, PriceModelID: owner, Route: choice,
			Definition: d, priority: r.Priority, weight: r.Weight,
			PricingAction: price.routingAction(d.Kind, in)}
		if block, ok := c.blocks.For(d.ConnectionID, d.ID); ok {
			row.Block = &block
			if reason == "" {
				reason = "暂时熔断"
			}
		}
		row.Eligible, row.Reason = reason == "", reason
		rows = append(rows, row)
	}
	seed := in.Seed
	if m.RoutingMode == "request" && in.RequestID != "" {
		seed = in.Seed + "\x00" + in.RequestID
	}
	key, _ := json.Marshal([]any{m.ID, m.Version, seed, in.Parameters})
	rankRoutes(rows, key)
	return rows
}

func (c routeCatalog) healthy(d models.PricingDefinition) bool {
	_, blocked := c.blocks.For(d.ConnectionID, d.ID)
	return !blocked && c.group.Allows(d.ConnectionID)
}

// Draw without replacement. Stable mode preserves the original first draw.
// Only candidates of the highest remaining priority participate in each round.
func rankRoutes(rows []RouteDecision, key []byte) {
	hash := sha256.Sum256(key)
	for rank := 1; rank <= len(rows); rank++ {
		priority, total := -1, 0
		for _, d := range rows {
			if !d.Eligible || d.Rank != 0 || d.priority < priority {
				continue
			}
			if d.priority > priority {
				priority, total = d.priority, 0
			}
			total += d.weight
		}
		if total == 0 {
			break
		}
		ticket := int(binary.BigEndian.Uint64(hash[:8]) % uint64(total))
		for i, d := range rows {
			if !d.Eligible || d.Rank != 0 || d.priority != priority {
				continue
			}
			ticket -= d.weight
			if ticket < 0 {
				rows[i].Rank = rank
				rows[i].Selected = rank == 1
				break
			}
		}
		hash = sha256.Sum256(hash[:])
	}
}

func routeMismatch(r LogicalRoute, d models.PricingDefinition, in models.RouteIntent) string {
	if !r.Enabled {
		return "线路已停用"
	}
	if !d.CanGenerate {
		return "渠道或型号不可用"
	}
	if reason := models.ChatMismatch(d, in); reason != "" {
		return reason
	}
	if models.ValidateParameters(d.PublicModel, in.Parameters) != nil {
		return "规格不匹配"
	}
	if in.Images >= 0 && (in.Images < d.MinImages || in.Images > d.MaxImages) {
		return "图片数量不匹配"
	}
	if in.Videos >= 0 && (in.Videos < d.MinVideos || in.Videos > d.MaxVideos) {
		return "视频数量不匹配"
	}
	if in.Audios > 0 && !d.SupportsAudioReference {
		return "不支持参考音频"
	}
	if d.PromptLimit > 0 && in.PromptLength > d.PromptLimit {
		return "提示词超出渠道上限"
	}
	return ""
}
func routeExclusion(r LogicalRoute, d models.PricingDefinition, price routeTariff,
	revision string, in models.RouteIntent) string {
	if reason := routeMismatch(r, d, in); reason != "" {
		return reason
	}
	if price.ID == "" || price.TemplateRevision != revision {
		return "缺少有效售价"
	}
	return price.coverageError(d, in)
}

func (p routeTariff) routingAction(kind string, in models.RouteIntent) string {
	action := in.Action
	if action == "" {
		if kind == "chat" {
			return "inference"
		}
		action = "generation"
	}
	if in.Videos > 0 && action == "generation" && slices.ContainsFunc(p.coverageRules(), func(r coverageRule) bool {
		return r.Action == "video_reference"
	}) {
		return "video_reference"
	}
	return action
}

func (s *Service) choose(ctx context.Context, id, revision string, in models.RouteIntent) (LogicalModel,
	[]RouteSelection, error) {
	m, c, err := s.logical(ctx, id)
	if err != nil {
		return m, nil, err
	}
	if !m.Enabled || revision != m.publicRevision(c) {
		return m, nil, models.ErrConflict
	}
	decisions := m.decisions(c, in)
	routes := make([]RouteSelection, len(decisions))
	count := 0
	blocked, documentsRejected := false, false
	for _, d := range decisions {
		documentsRejected = documentsRejected || d.Reason == models.DocumentMismatch
		if d.Reason == "暂时熔断" {
			blocked = true
		}
		if d.Rank > 0 {
			routes[d.Rank-1] = d.Route
			count++
		}
	}
	if count == 0 {
		if blocked {
			return m, nil, platform.ErrCircuit
		}
		if documentsRejected {
			return m, nil, models.ErrDocumentLimit
		}
		return m, nil, models.ErrInvalid
	}
	routes = routes[:count]
	return m, routes, nil
}

func (s *Service) resolveExecution(ctx context.Context, id, revision string, params map[string]any,
	avatar bool) (Execution, error) {
	return s.ResolveMediaIntent(ctx, id, revision, models.RouteIntent{Parameters: params,
		Images: -1, Videos: -1}, avatar)
}

func (s *Service) ResolveMediaIntent(ctx context.Context, id, revision string, in models.RouteIntent,
	avatar bool) (Execution, error) {
	if !strings.HasPrefix(revision, "logical-") {
		ex, err := s.mediaOrder(ctx, id, revision, in.Parameters, avatar, true)
		if err != nil {
			return Execution{}, err
		}
		// Direct orders have no logical channel ID. Carry the already resolved wire ID
		// into both pricing snapshots, even when a tool transforms its billing parameters.
		ex.Route.UpstreamModel = ex.UpstreamModel
		if in.Audios > 0 && !ex.Model.SupportsAudioReference {
			return Execution{}, models.ErrInvalid
		}
		return ex, platform.CheckCurrentRoute(s.DB.WithContext(ctx), ex.ConnectionID, id)
	}
	m, routes, err := s.choose(ctx, id, revision, in)
	if err != nil {
		return Execution{}, err
	}
	var result Execution
	for i, r := range routes {
		ex, e := s.mediaOrder(ctx, r.ChannelModelID, r.ChannelRevision, in.Parameters, avatar, false)
		if e != nil {
			return Execution{}, e
		}
		ex.Route = r
		ex.Model.ID, ex.Model.Name, ex.Model.Revision, ex.Model.Selection = id, m.Name, revision, "logical"
		if i == 0 {
			result = ex
		} else {
			result.Alternatives = append(result.Alternatives, ex)
		}
	}
	return result, nil
}

func (s *Service) ResolveChat(ctx context.Context, id, revision string) (ChatExecution, error) {
	return s.ResolveChatIntent(ctx, id, revision, models.RouteIntent{})
}

func (s *Service) ResolveChatIntent(ctx context.Context, id, revision string,
	in models.RouteIntent) (ChatExecution, error) {
	s, err := s.forChatRequest(ctx)
	if err != nil {
		return ChatExecution{}, err
	}
	if !strings.HasPrefix(revision, "logical-") {
		ex, err := s.chatOrder(ctx, id, revision, true)
		if err != nil {
			return ChatExecution{}, err
		}
		if !ex.Model.DocumentLimits.Accepts(in) {
			return ChatExecution{}, models.ErrDocumentLimit
		}
		return ex, platform.CheckCurrentRoute(s.DB.WithContext(ctx), ex.ConnectionID, id)
	}
	m, routes, err := s.choose(ctx, id, revision, in)
	if err != nil {
		return ChatExecution{}, err
	}
	r := routes[0]
	ex, err := s.chatOrder(ctx, r.ChannelModelID, r.ChannelRevision, false)
	if err != nil {
		return ChatExecution{}, err
	}
	ex.Route = r
	ex.Model.ID, ex.Model.Name, ex.Model.Revision, ex.Model.Selection = id, m.Name, revision, "logical"
	for _, candidate := range routes[1:] {
		next, e := s.chatOrder(ctx, candidate.ChannelModelID, candidate.ChannelRevision, false)
		if e != nil {
			return ChatExecution{}, e
		}
		// Keep the same request and budget contract when switching before the first response.
		left, right := ex.Config, next.Config
		// Input capacities were already matched against the actual request. Keep
		// wire format, context limits and the selected reasoning effort stable.
		effort := in.ReasoningEffort
		if effort == "" {
			effort = left.ReasoningEffort
		}
		if effort != "provider-default" && !slices.Contains(right.AllowedReasoningEfforts, effort) {
			continue
		}
		if !reflect.DeepEqual(chatWireConfig(left), chatWireConfig(right)) {
			continue
		}
		next.Route = candidate
		ex.Alternatives = append(ex.Alternatives, next)
	}
	return ex, nil
}

func chatWireConfig(c models.ChatConfig) models.ChatConfig {
	c.CapabilitySource, c.ReasoningEffort = "", ""
	c.AllowedReasoningEfforts = nil
	c.MaxImages, c.MaxVideos = nil, nil
	c.MaxDocuments, c.MaxDocumentMB, c.MaxDocumentsMB = nil, nil, nil
	c.SupportsImages, c.SupportsVideos = false, false
	return c
}

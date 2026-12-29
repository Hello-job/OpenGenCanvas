package credits

import (
	"context"
	"sort"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/storefront"
)

type BillingImpact struct {
	Preview      string        `json:"preview"`
	Version      int64         `json:"version"`
	Groups       []GroupImpact `json:"groups"`
	Unpriced     []string      `json:"unpriced"`
	MissingCost  []string      `json:"missingCost"`
	MissingUsage []string      `json:"missingUsage"`
	Metered      []string      `json:"metered"`
	NoBalance    int64         `json:"noBalance"`
	Held         string        `json:"held"`
	Unknown      int64         `json:"unknown"`
	Recharge     bool          `json:"recharge"`
}
type GroupImpact struct {
	Name         string   `json:"name"`
	Available    int      `json:"available"`
	Lost         []string `json:"lost"`
	First        string   `json:"first,omitempty"`
	Sample       string   `json:"sample,omitempty"`
	Budget       string   `json:"budget,omitempty"`
	BudgetShort  int64    `json:"budgetShort"`
	Insufficient int64    `json:"insufficient"`
}

func impactCatalog(ctx context.Context, s *storefront.Service) (map[string]string, []models.ChatModel, error) {
	media, err := s.Public(ctx)
	if err != nil {
		return nil, nil, err
	}
	chats, err := s.PublicAgentChat(ctx)
	if err != nil {
		return nil, nil, err
	}
	result := map[string]string{}
	for _, m := range media {
		result[m.ID] = m.Name
	}
	for _, m := range chats {
		result[m.ID] = m.Name
	}
	return result, chats, nil
}

// Use a fixed routing sample. Actual first-call affordability may vary by intent and route.
func (s *Service) groupImpact(ctx context.Context, g *sales.Group, task platform.Policy) (GroupImpact, error) {
	row := GroupImpact{Name: g.Name, Lost: []string{}}
	ctx = sales.Preview(ctx, g)
	before, _, err := impactCatalog(ctx, s.Models)
	if err != nil {
		return row, err
	}
	after, chats, err := impactCatalog(storefront.EnforcedCatalog(ctx), s.Models)
	if err != nil {
		return row, err
	}
	row.Available = len(after)
	for id, name := range before {
		if _, ok := after[id]; !ok {
			row.Lost = append(row.Lost, name+" · "+id)
		}
	}
	sort.Strings(row.Lost)
	if len(chats) == 0 {
		return row, nil
	}
	model := chats[0]
	chat, err := s.Models.ResolveChatIntent(storefront.EnforcedCatalog(ctx), model.ID, model.Revision,
		models.RouteIntent{Seed: "billing-preview", ChatScope: "agent"})
	if err != nil || chat.Config.ContextWindow == nil {
		return row, nil
	}
	frozen, err := FreezeSelectionTx(s.DB, model.ID, model.Revision, chat.Route)
	if err != nil {
		return row, err
	}
	if frozen.Price == nil {
		return row, nil
	}
	frozen.Sales = terms(g, frozen.Price.ModelID)
	in := ExecutionInput{
		Kind:        "agent",
		InputLimit:  int64(*chat.Config.ContextWindow),
		OutputLimit: int64(chat.Config.OutputLimit(task.Task.AgentOutputTokens)),
		BudgetCalls: task.Task.AgentModelCalls,
	}
	first, err := firstCallCost(frozen, in)
	if err != nil {
		return row, nil
	}
	rule := selectPriceRule(*frozen.Price, nil, "inference")
	if rule == nil {
		return row, nil
	}
	ceiling, err := groupedBudget(frozen, in, *rule)
	if err != nil {
		return row, nil
	}
	row.Budget = minorText(&ceiling)
	row.First = minorText(&first)
	row.Sample = model.Name
	// An account can afford the first call but lack room for the inference hold.
	var counts struct{ Insufficient, BudgetShort int64 }
	err = personalBalances(s.DB).Joins("LEFT JOIN sales_members sm ON sm.user_id=u.id").
		Where("COALESCE(sm.group_id,'default')=?", g.ID).
		Select("COUNT(*) FILTER (WHERE COALESCE(a.available,0)<? OR u.agent_run_limit<?) AS insufficient,"+
			"COUNT(*) FILTER (WHERE u.agent_run_limit<? OR COALESCE(a.available,"+
			"0)<LEAST(u.agent_run_limit,?)) AS budget_short", first, first, first, ceiling).Scan(&counts).Error
	row.Insufficient, row.BudgetShort = counts.Insufficient, counts.BudgetShort
	return row, err
}
func personalBalances(tx *gorm.DB) *gorm.DB {
	return tx.Table("users u").
		Joins("LEFT JOIN credit_accounts a ON a.scope_id=('personal:'||u.id) AND a.member_id=''").
		Where("NOT u.disabled")
}

// Operational counts may move while the operator reviews. Bind the configuration
// versions and model availability, never a rapidly changing wallet snapshot.
func (s *Service) BillingImpact(ctx context.Context, actor string) (BillingImpact, error) {
	out := BillingImpact{
		Groups:       []GroupImpact{},
		MissingCost:  []string{},
		MissingUsage: []string{},
		Metered:      []string{},
		Unpriced:     []string{},
	}
	db := s.DB.WithContext(ctx)
	if err := admin(db, actor); err != nil {
		return out, err
	}
	current, err := platform.Read(db)
	if err != nil {
		return out, err
	}
	out.Version = current.Version
	cfg, err := currentCommerce(db)
	if err != nil {
		return out, err
	}
	out.Recharge = cfg.Policy.Enabled
	var groups []sales.Group
	if err = db.Order("id").Find(&groups).Error; err != nil {
		return out, err
	}
	// Route edits and changes to the provider connection can keep a public
	// capability revision unchanged. Include the publication versions as well.
	var catalog []struct {
		ID, Connection           string
		Version, ProviderVersion int64
	}
	if err = db.Table("published_models m").Select(
		"m.id, m.version, COALESCE(c.id::text,'') AS connection, COALESCE(c.version,0) AS provider_version",
	).
		Joins("LEFT JOIN provider_connections c ON c.id=m.connection_id").
		Where("m.archived_at IS NULL").Order("m.id").Scan(&catalog).Error; err != nil {
		return out, err
	}
	versions := []any{actor, current.Version, cfg.Version, catalog}
	for i := range groups {
		g := &groups[i]
		if err = g.LoadPlatform(db); err != nil {
			return out, err
		}
		row, e := s.groupImpact(ctx, g, current.Policy)
		if e != nil {
			return out, e
		}
		out.Groups = append(out.Groups, row)
		versions = append(
			versions,
			[]any{g.ID, g.Version, g.Platform.Version, row.Available, row.Lost, row.Sample, row.First, row.Budget},
		)
	}
	prices, err := s.Prices(ctx, actor)
	if err != nil {
		return out, err
	}
	versions = out.addPriceImpact(prices, versions)
	if err = personalBalances(db).Where("COALESCE(a.available,0)=0").Count(&out.NoBalance).Error; err != nil {
		return out, err
	}
	var totals struct {
		Held    string
		Unknown int64
	}
	err = db.Model(&Reservation{}).Select(
		"COALESCE(SUM(amount),0)::text AS held,COUNT(*) FILTER (WHERE state='uncertain') AS unknown",
	).Where("state IN ('reserved','uncertain')").Scan(&totals).Error
	out.Held, out.Unknown = totals.Held, totals.Unknown
	out.Preview = digest(versions)
	return out, err
}

func (out *BillingImpact) addPriceImpact(prices []PriceModel, versions []any) []any {
	sort.Slice(prices, func(i, j int) bool { return prices[i].Model.ID < prices[j].Model.ID })
	for _, item := range prices {
		if !item.Enabled {
			continue
		}
		name := item.Model.Name + " · " + item.ConnectionName
		versions = append(versions, []any{item.Model.ID, item.Model.Revision, item.Version,
			item.Procurement, item.TokenMetering, item.GatewayPricing})
		if item.Price == nil || item.Price.TemplateRevision != item.Model.Revision {
			out.Unpriced = append(out.Unpriced, name)
			continue
		}
		cost := item.Procurement
		missing := item.Provider != "logical" && (cost == nil ||
			cost.TemplateRevision != item.Model.Revision || len(cost.Tiers) == 0)
		metered := false
		for _, r := range item.Price.Rules {
			if (r.Unit == "token" || r.CostUnit == "token") && !item.TokenMetering ||
				r.Settlement == GatewaySettlement && !item.GatewayPricing {
				out.MissingUsage = append(out.MissingUsage, name+" · "+r.Action)
			}
			metered = metered || r.Program != nil && r.Program.Metered() ||
				r.Unit == "token" || r.CostUnit == "token" || r.Settlement != ""
		}
		if missing {
			out.MissingCost = append(out.MissingCost, name)
		}
		if metered {
			out.Metered = append(out.Metered, name)
		}
	}
	return versions
}

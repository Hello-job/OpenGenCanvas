package credits

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

type PortablePrice struct {
	Rules       []Rule                     `json:"rules,omitempty"`
	Procurement *[]gateway.ProcurementTier `json:"procurement,omitempty"`
}
type PortableChannel struct {
	Bundle models.ChannelBundle `json:"bundle"`
	Prices []PortablePrice      `json:"prices,omitempty"`
}
type ChannelArchive struct {
	Format   int               `json:"format"`
	Scale    int               `json:"scale"`
	Channels []PortableChannel `json:"channels"`
}
type ArchiveDestination struct {
	Target string `json:"target,omitempty"`
	Key    string `json:"key,omitempty"`
}
type ArchiveImport struct {
	Archive        ChannelArchive       `json:"archive"`
	Targets        []ArchiveDestination `json:"targets"`
	DisableMatched bool                 `json:"disableMatched,omitempty"`
	IncludePricing bool                 `json:"includePricing"`
	Preview        string               `json:"preview,omitempty"`
}
type ArchiveChange struct {
	Enabled  bool                  `json:"enabled"`
	Channel  string                `json:"channel"`
	Name     string                `json:"name"`
	Before   *models.TransferModel `json:"before,omitempty"`
	OldPrice *PortablePrice        `json:"oldPrice,omitempty"`
}
type ArchivePlan struct {
	Preview       string               `json:"preview"`
	IDs           []string             `json:"ids"`
	Changes       []ArchiveChange      `json:"changes"`
	ChannelOrders []ArchiveOrderChange `json:"channelOrders,omitempty"`
}
type ArchiveOrderChange struct {
	Channel  string `json:"channel"`
	Previous *int   `json:"previous,omitempty"`
	Imported int    `json:"imported"`
}

func portablePrice(state copySource) PortablePrice {
	p := PortablePrice{}
	if state.Sale != nil && state.Sale.TemplateRevision == state.Revision {
		// A global policy version is local to its database. Preserve the compiled
		// prices without attaching them to an unrelated target policy of the same number.
		p.Rules = slices.Clone(state.Sale.Rules)
		for i := range p.Rules {
			if p.Rules[i].GlobalVersion != 0 {
				p.Rules[i].AutoExtras = len(p.Rules[i].Items) > 0
				p.Rules[i].GlobalVersion = 0
			}
		}
	}
	if state.Cost.ID != "" && state.Cost.TemplateRevision == state.Revision {
		p.Procurement = &state.Cost.Tiers
	}
	return p
}

func archiveRows(tx *gorm.DB, id string) ([]models.Published, error) {
	var rows []models.Published
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("connection_id=? AND archived_at IS NULL", id).
		Order("sort_order,created_at,id").Find(&rows).Error
	return rows, err
}

func ExportArchive(ctx context.Context, s *storefront.Service, actor string,
	ids []string, prices bool) (ChannelArchive, error) {
	out := ChannelArchive{Format: 2, Scale: Scale}
	if len(ids) < 1 || len(ids) > 32 {
		return out, models.ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		rows, err := archiveExportTargets(tx, ids)
		if err != nil {
			return err
		}
		total := 0
		for _, row := range rows {
			bundle, err := s.WithDB(tx).ExportChannel(ctx, row.ID)
			if err != nil {
				return err
			}
			total += len(bundle.Models)
			if total > 100 {
				return models.ErrInvalid
			}
			ch := PortableChannel{Bundle: bundle}
			if prices {
				if err := exportPrices(tx, s, row.ID, &ch); err != nil {
					return err
				}
			}
			out.Channels = append(out.Channels, ch)
		}
		raw, err := json.Marshal(out)
		if err == nil && len(raw) > 1800000 {
			return models.ErrInvalid
		}
		return err
	})
	return out, err
}

func archiveExportTargets(tx *gorm.DB, ids []string) ([]models.Connection, error) {
	seen := map[string]bool{}
	for _, id := range ids {
		if seen[id] || !validID(id) {
			return nil, models.ErrInvalid
		}
		seen[id] = true
	}
	var rows []models.Connection
	err := tx.Select("id").Where("id IN ?", ids).Order("sort_order,created_at,id").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	if len(rows) != len(ids) {
		return nil, models.ErrNotFound
	}
	return rows, nil
}

func exportPrices(tx *gorm.DB, s *storefront.Service, id string, ch *PortableChannel) error {
	rows, err := archiveRows(tx, id)
	if err != nil {
		return err
	}
	for _, r := range rows {
		d, err := definition(tx, s, r.ID)
		if err != nil {
			return err
		}
		state, err := readCopySource(tx, d)
		if err != nil {
			return err
		}
		if (state.Sale != nil && state.Sale.TemplateRevision != state.Revision) ||
			(state.Cost.ID != "" && state.Cost.TemplateRevision != state.Revision) {
			return models.ErrConflict
		}
		ch.Prices = append(ch.Prices, portablePrice(state))
	}
	return nil
}

var previewArchive = errors.New("rollback_archive_preview")

func ImportArchive(ctx context.Context, s *storefront.Service, actor string, in ArchiveImport) (ArchivePlan, error) {
	out := ArchivePlan{IDs: []string{}, Changes: []ArchiveChange{}}
	a := in.Archive
	if a.Format != 2 || a.Scale != Scale || len(a.Channels) < 1 || len(a.Channels) > 32 ||
		len(in.Targets) != len(a.Channels) {
		return out, models.ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		job := archiveJob{s: s.WithDB(tx), actor: actor, preview: in.Preview == "", plan: &out,
			stamps: []any{a, in.IncludePricing}}
		if err := job.importChannels(ctx, in); err != nil {
			return err
		}
		batch := newID()
		if !job.preview {
			var ok bool
			batch, _, ok = strings.Cut(in.Preview, ".")
			if !ok || !validID(batch) {
				return models.ErrConflict
			}
		}
		out.Preview = batch + "." + digest([]any{actor, batch, job.stamps})
		if job.preview {
			out.IDs = []string{}
			return previewArchive
		}
		if in.Preview != out.Preview {
			return models.ErrConflict
		}
		for _, c := range out.Changes {
			if c.Enabled && !in.DisableMatched {
				return models.ErrConflict
			}
		}
		return job.record(batch)
	})
	if errors.Is(err, previewArchive) {
		return out, nil
	}
	return out, err
}

func (job *archiveJob) importChannels(ctx context.Context, in ArchiveImport) error {
	a := in.Archive
	total := 0
	seen := map[string]bool{}
	for i, b := range a.Channels {
		dest := in.Targets[i]
		total += len(b.Bundle.Models)
		if total > 100 || b.Bundle.Format != 1 || b.Bundle.Models == nil ||
			len(b.Prices) != 0 && len(b.Prices) != len(b.Bundle.Models) || dest.Target != "" && seen[dest.Target] {
			return models.ErrInvalid
		}
		seen[dest.Target] = true
		if !in.IncludePricing {
			b.Prices = nil
		}
		if err := job.apply(ctx, b, dest); err != nil {
			return err
		}
	}
	return nil
}

type archiveJob struct {
	s       *storefront.Service
	actor   string
	preview bool
	plan    *ArchivePlan
	stamps  []any
	changes []archiveUndo
}
type archivedBinding struct {
	enabled, managed bool
	id               string
	version          int64
	before           *models.TransferModel
}

func (j *archiveJob) target(ctx context.Context, b models.ChannelBundle, d ArchiveDestination) (
	models.Connection, map[string]archivedBinding, error) {
	var c models.Connection
	existing := map[string]archivedBinding{}
	j.stamps = append(j.stamps, d.Target)
	if d.Target == "" {
		key := d.Key
		if j.preview && !models.AllowsCredentiallessDraft(b.Provider, b.BaseURL) {
			key = "preview-only"
		}
		disabled := false
		c, err := j.s.SaveConnection(ctx, "", models.ConnectionInput{Name: b.Name, Provider: b.Provider,
			BaseURL: b.BaseURL,
			APIKey:  key, Enabled: &disabled, NewAPIReceipts: &b.NewAPIReceipts, RequestTimeoutSeconds: &b.Timeout,
			ConcurrencyLimit: &b.Concurrency})
		return c, existing, err
	}
	old, err := j.s.ExportChannel(ctx, d.Target)
	if err != nil {
		return c, nil, err
	}
	if d.Key != "" || b.Provider != old.Provider || b.NewAPIReceipts != old.NewAPIReceipts ||
		b.BaseURL != old.BaseURL {
		return c, nil, models.ErrInvalid
	}
	if err := j.s.DB.First(&c, "id=?", d.Target).Error; err != nil {
		return c, nil, err
	}
	j.stamps = append(j.stamps, c.Version, old)
	rows, err := archiveRows(j.s.DB, d.Target)
	if err != nil {
		return c, nil, err
	}
	for i, r := range rows {
		key := r.TemplateID + "\x00" + r.Name
		if _, ok := existing[key]; ok {
			return c, nil, models.ErrConflict
		}
		existing[key] = archivedBinding{r.Enabled, r.AdminManaged, r.ID, r.Version, &old.Models[i]}
	}
	return c, existing, nil
}

func (j *archiveJob) apply(ctx context.Context, b PortableChannel, d ArchiveDestination) error {
	c, old, err := j.target(ctx, b.Bundle, d)
	if err != nil {
		return err
	}
	created := d.Target == ""
	originalOrder, err := j.applyOrder(ctx, c, b.Bundle.SortOrder, created)
	if err != nil {
		return err
	}
	j.plan.IDs = append(j.plan.IDs, c.ID)
	undoChannel := archiveUndo{Connection: c.ID, NewChannel: created, BeforeOrder: originalOrder}
	if len(b.Bundle.Models) == 0 {
		j.changes = append(j.changes, undoChannel)
	}
	seen := map[string]bool{}
	for i, r := range b.Bundle.Models {
		key := r.TemplateID + "\x00" + strings.TrimSpace(r.Name)
		if seen[key] || strings.TrimSpace(r.Name) == "" {
			return models.ErrInvalid
		}
		seen[key] = true
		target := old[key]
		undo := archiveUndo{Connection: c.ID, NewChannel: created, Name: r.Name,
			Before: target.before, Enabled: target.enabled, Managed: target.managed}
		if i == 0 {
			undo.BeforeOrder = originalOrder
		}
		id, err := j.applyBinding(ctx, b.Bundle.Name, r, target, &undo)
		if err != nil {
			return err
		}
		if len(b.Prices) != 0 {
			if err := j.importPrices(id, b.Prices[i]); err != nil {
				return err
			}
		}
	}
	return nil
}

func (j *archiveJob) applyOrder(ctx context.Context, c models.Connection, position *int, created bool) (*int, error) {
	if position == nil || *position == c.SortOrder {
		return nil, nil
	}
	if err := j.s.SetTransferOrder(ctx, c.ID, *position); err != nil {
		return nil, err
	}
	change := ArchiveOrderChange{Channel: c.Name, Imported: *position}
	if !created {
		change.Previous = &c.SortOrder
	}
	j.plan.ChannelOrders = append(j.plan.ChannelOrders, change)
	return &c.SortOrder, nil
}

func (j *archiveJob) applyBinding(
	ctx context.Context, channel string, r models.TransferModel, target archivedBinding, undo *archiveUndo,
) (string, error) {
	change := ArchiveChange{Channel: channel, Name: r.Name, Before: target.before, Enabled: target.enabled}
	if target.before != nil {
		before, err := definition(j.s.DB, j.s, target.id)
		if err != nil {
			return "", err
		}
		state, err := readCopySource(j.s.DB, before)
		if err != nil {
			return "", err
		}
		j.stamps = append(j.stamps, state)
		undo.Previous = archiveVersions(state)
		undo.Revision, undo.CostID = state.Revision, state.Cost.ID
		if state.Sale != nil {
			undo.SaleID = state.Sale.ID
		}
		p := portablePrice(state)
		change.OldPrice = &p
	}
	j.plan.Changes = append(j.plan.Changes, change)
	input := r.DisabledInput(undo.Connection)
	input.Version = target.version
	row, err := j.s.SaveTransferModel(ctx, target.id, input, r)
	if err != nil {
		return "", err
	}
	undo.Model = row.ID
	j.changes = append(j.changes, *undo)
	return row.ID, nil
}

func (j *archiveJob) importPrices(id string, p PortablePrice) error {
	tx := j.s.DB
	d, err := definition(tx, j.s, id)
	if err != nil {
		return err
	}
	state, err := readCopySource(tx, d)
	if err != nil {
		return err
	}
	if p.Rules != nil {
		if len(p.Rules) == 0 {
			return models.ErrInvalid
		}
		if slices.ContainsFunc(p.Rules, func(r Rule) bool { return r.GlobalVersion != 0 }) {
			return models.ErrInvalid
		}
		if p.Rules[0].Settlement == GatewaySettlement {
			if !validPortableGateway(d, p.Rules) {
				return models.ErrInvalid
			}
			if err := applyGatewayRate(tx, d.ConnectionID, p.Rules[0].GatewayFixedRate, p.Rules); err != nil {
				return err
			}
		} else if validateModelPrices(d, p.Rules) != nil {
			return models.ErrInvalid
		}
		_, err = publishPriceTx(tx, j.actor, id, PriceInput{Version: state.BookVersion,
			TemplateRevision: d.Revision, Rules: p.Rules})
		if err != nil {
			return err
		}
	}
	if p.Procurement != nil {
		cost := gateway.Procurement{ID: newID(), ModelID: id, CreatedBy: j.actor,
			ProcurementInput: gateway.ProcurementInput{
				Version: state.Cost.Version + 1, TemplateRevision: d.Revision, Tiers: *p.Procurement}}
		if cost.Validate(d) != nil {
			return models.ErrInvalid
		}
		return tx.Create(&cost).Error
	}
	return nil
}

// Gateway rules are generated by the server. Reject any additional fields a file might carry.
func validPortableGateway(d models.PricingDefinition, rules []Rule) bool {
	first := rules[0]
	if !d.GatewayPricing {
		return false
	}
	mult := first.GatewayMultiplierBPS
	if mult == 0 {
		mult = 10000
	}
	in := GatewayPriceInput{ReserveMinor: first.Rate, QuotaPerUSD: first.GatewayQuotaPerUnit, MultiplierBPS: mult}
	if d.Kind == "image" {
		for _, rule := range rules[1:] {
			size, _ := rule.When["size"].(string)
			quality, _ := rule.When["quality"].(string)
			in.ReserveTiers = append(in.ReserveTiers, GatewayReserveTier{
				Size: size, Quality: quality, ReserveMinor: rule.Rate,
			})
		}
	}
	expected, err := in.conversionRules(d.PublicModel)
	if err != nil {
		return false
	}
	if first.GatewayFixedRate != "" {
		if _, err := amount(first.GatewayFixedRate, false); err != nil {
			return false
		}
	}
	for i := range expected {
		expected[i].GatewayMultiplierBPS = first.GatewayMultiplierBPS
		expected[i].GatewayFixedRate = first.GatewayFixedRate
		expected[i].Free = first.GatewayFixedRate == "0"
	}
	return reflect.DeepEqual(expected, rules)
}

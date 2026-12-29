package credits

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storefront"
)

func definition(tx *gorm.DB, service *storefront.Service, id string) (models.PricingDefinition, error) {
	rows, e := service.WithDB(tx).PricingDefinitions(tx.Statement.Context)
	if e != nil {
		return models.PricingDefinition{}, e
	}
	for _, m := range rows {
		if m.ID == id {
			return m, nil
		}
	}
	return models.PricingDefinition{}, ErrPricing
}
func decodePrice(p *Price) error {
	if json.Unmarshal([]byte(p.RulesJSON), &p.Rules) != nil {
		return ErrPricing
	}
	return nil
}
func validRules(m models.PublicModel, rules []Rule) error {
	if len(rules) == 0 || len(rules) > 64 {
		return ErrInvalid
	}
	fields := map[string]models.Field{}
	for _, f := range m.Fields {
		fields[f.Key] = f
	}
	for i, r := range rules {
		action := r.Action
		if action == "" {
			action = "generation"
			if m.Kind == "chat" {
				action = "inference"
			}
		}
		rules[i].Action = action
		if r.When == nil {
			rules[i].When = map[string]any{}
		}
		if err := validatePriceRule(m, fields, rules[i]); err != nil {
			return err
		}
		for _, prev := range rules[:i] {
			if prev.Action == action && gateway.Overlap(prev.When, r.When) {
				return ErrInvalid
			}
		}
	}
	return nil
}

func validatePriceRule(m models.PublicModel, fields map[string]models.Field, r Rule) error {
	if r.GatewayFixedRate != "" || r.GatewayMultiplierBPS != 0 || r.GatewayQuotaPerUnit != 0 ||
		r.Settlement == GatewaySettlement {
		return ErrInvalid
	}
	if r.Program != nil || r.Unit == "expression" {
		return validateExpressionRule(m, fields, r)
	}
	if !validChargeItems(m, fields, r) || !validRuleRates(r) || !validReferenceImagePricing(m, r) ||
		!gateway.ValidScope(m, fields, r.Action, r.When) {
		return ErrInvalid
	}
	if r.CostUnit != "" {
		if r.Cost == nil || !gateway.ValidMeterUnit(m, fields, r.Action, r.CostUnit) {
			return ErrInvalid
		}
	}
	if r.Reserve != "" {
		n, err := amount(r.Reserve, false)
		if r.Unit != "token" || m.Kind == "chat" || err != nil || n <= 0 {
			return ErrInvalid
		}
	}
	if !gateway.ValidMeterUnit(m, fields, r.Action, r.Unit) {
		return ErrInvalid
	}
	return nil
}

func (r Rule) supplierUnit() string {
	if r.CostUnit != "" {
		return r.CostUnit
	}
	return r.Unit
}

func validRuleRates(r Rule) bool {
	if r.Cost != nil && !r.Cost.Valid(r.supplierUnit()) {
		return false
	}
	if r.Unit == "token" {
		return !r.Free && r.Rate == "0" && r.Tokens != nil && r.Tokens.valid()
	}
	n, err := amount(r.Rate, false)
	if r.ReferenceImageRate != "" {
		additional, refErr := amount(r.ReferenceImageRate, false)
		return err == nil && refErr == nil && additional > 0 && !r.Free && r.Tokens == nil
	}
	hasSaleItems := slices.ContainsFunc(r.Items, func(i ChargeItem) bool { return i.SaleRate != "" })
	return err == nil && (n == 0 && !hasSaleItems) == r.Free && r.Tokens == nil
}

func tokenMetering(m models.PricingDefinition) bool { return m.ReportsTokens() }

func validateModelPrices(m models.PricingDefinition, rules []Rule) error {
	if len(rules) == 0 || len(rules) > 64 {
		return ErrInvalid
	}
	for _, r := range rules {
		if r.Program != nil && !validSaleProgram(m, r) {
			return ErrProgram
		}
		if (r.Unit == "token" || r.CostUnit == "token") && !tokenMetering(m) {
			return ErrInvalid
		}
	}
	if err := compileSaleRules(rules); err != nil {
		return err
	}
	if err := validRules(m.PublicModel, rules); err != nil {
		return err
	}
	for _, rule := range rules {
		if err := validateVideoFormulas(m, rule); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) Prices(ctx context.Context, actor string) ([]PriceModel, error) {
	out := []PriceModel{}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := admin(tx, actor); e != nil {
			return e
		}
		defs, e := s.Models.WithDB(tx).PricingDefinitions(ctx)
		if e != nil {
			return e
		}
		items, err := gateway.CatalogItems(tx, defs)
		if err != nil {
			return err
		}
		listings, err := storefront.All(tx)
		if err != nil {
			return err
		}
		for _, m := range items {
			listing := listings[m.Model.ID]
			item := PriceModel{GatewayItem: m, Listed: listing.Enabled, ListingVersion: listing.Version}
			if err := item.readPublishedPrice(tx); err != nil {
				return err
			}
			if plugin := item.estimatePlugin(); plugin != nil {
				setting, err := loadEstimatePlugin(tx, item.Model.ID, plugin)
				if err != nil {
					return err
				}
				item.EstimatePlugin = &setting
			}
			out = append(out, item)
		}
		return nil
	})
	return out, e
}

// PriceRevision lets a paid trial check its tariff without loading other models.
func (s *Service) PriceRevision(ctx context.Context, actor, id string) (string, error) {
	if !validID(id) {
		return "", ErrInvalid
	}
	var result struct{ TemplateRevision string }
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		return tx.Table("model_price_books b").Select("r.template_revision").
			Joins("JOIN model_price_revisions r ON r.id=b.revision_id AND r.model_id=b.model_id").
			Where("b.model_id=?", id).Scan(&result).Error
	})
	return result.TemplateRevision, err
}

func (item *PriceModel) readPublishedPrice(tx *gorm.DB) error {
	var book Book
	err := tx.First(&book, "model_id=?", item.Model.ID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	item.Version = book.Version
	if book.RevisionID == nil {
		return nil
	}
	var p Price
	if err = tx.First(&p, "id=?", *book.RevisionID).Error; err != nil {
		return err
	}
	if err = decodePrice(&p); err != nil {
		return err
	}
	item.Price = &p
	return nil
}
func (s *Service) Publish(ctx context.Context, actor, model string, in PriceInput) (Price, error) {
	var out Price
	if !validID(model) || in.Version < 0 {
		return out, ErrInvalid
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := admin(tx, actor); e != nil {
			return e
		}
		if e := compileGlobalRules(tx, in.Rules); e != nil {
			return e
		}
		var row models.Published
		if e := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&row, "id=? AND archived_at IS NULL", model).Error; e != nil {
			return ErrPricing
		}
		m, e := definition(tx, s.Models, model)
		if e != nil {
			return e
		}
		if !in.ReplaceReceiptPricing {
			item := PriceModel{}
			item.Model.ID = model
			if err := item.readPublishedPrice(tx); err != nil {
				return err
			}
			if item.Price != nil && len(item.Price.Rules) > 0 &&
				item.Price.Rules[0].Settlement == GatewaySettlement {
				return ErrInvalid
			}
		}
		if m.Revision != in.TemplateRevision {
			return ErrConflict
		}
		if e = validateModelPrices(m, in.Rules); e != nil {
			return e
		}
		out, e = publishPriceTx(tx, actor, model, in)
		return e
	})
	return out, e
}

func publishPriceTx(tx *gorm.DB, actor, model string, in PriceInput) (Price, error) {
	if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,108))", model).Error; err != nil {
		return Price{}, err
	}
	book := Book{ModelID: model}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&book).Error; err != nil {
		return Price{}, err
	}
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&book, "model_id=?", model).Error; err != nil {
		return Price{}, err
	}
	if book.Version != in.Version {
		return Price{}, ErrConflict
	}
	raw, err := json.Marshal(in.Rules)
	if err != nil {
		return Price{}, ErrInvalid
	}
	out := Price{
		ID: newID(), ModelID: model, Version: book.Version + 1, TemplateRevision: in.TemplateRevision,
		RulesJSON: string(raw), Rules: in.Rules, CreatedBy: actor,
	}
	if err := tx.Create(&out).Error; err != nil {
		return Price{}, err
	}
	return out, tx.Model(&book).Updates(map[string]any{"version": out.Version, "revision_id": out.ID}).Error
}
func priceAmount(p Price, in QuoteInput) (int64, string, int64, error) {
	return priceAmountForAction(p, in, "generation")
}
func priceAmountForAction(p Price, in QuoteInput, action string) (int64, string, int64, error) {
	return standardPriceAmount(selectPriceRule(p, in.Parameters, action), in, 0)
}

func matchesScope(when, params map[string]any) bool {
	for k, v := range when {
		if !reflect.DeepEqual(params[k], v) {
			return false
		}
	}
	return true
}

func selectPriceRule(p Price, parameters map[string]any, action string) *Rule {
	var selected *Rule
	for i := range p.Rules {
		r := &p.Rules[i]
		ruleAction := r.Action
		if ruleAction == "" {
			ruleAction = "generation"
		}
		if ruleAction != action {
			continue
		}
		if matchesScope(r.When, parameters) && (selected == nil || len(r.When) > len(selected.When)) {
			selected = r
		}
	}
	return selected
}

func standardPriceAmount(selected *Rule, in QuoteInput, referenceImages int) (int64, string, int64, error) {
	if selected == nil {
		return 0, "", 0, ErrPricing
	}
	if selected.Program != nil {
		if selected.Program.Metered() {
			return 0, "", 0, ErrMetered
		}
		n, err := expressionAmount(freezeProgram(selected.Program, in, referenceImages).Final(nil))
		return n, selected.Unit, 1, err
	}
	quantity, err := meterQuantity(selected.Unit, in)
	if err != nil {
		return 0, "", 0, err
	}
	cost, err := fixedPriceAmount(selected, quantity, referenceImages)
	if err == nil && len(selected.Items) > 0 {
		var extra int64
		extra, _, err = itemTotals(selected.Items, in, referenceImages)
		cost, err = addCharge(cost, extra, err)
	}
	return cost, selected.Unit, quantity, err
}

func meterQuantity(unit string, in QuoteInput) (int64, error) {
	quantity := int64(1)
	switch unit {
	case "request", "expression":
	case "kilochars":
		quantity = int64((utf8.RuneCountInString(in.Prompt) + 999) / 1000)
	case "second":
		var err error
		quantity, err = requestedSeconds(in.Parameters["duration"])
		if err != nil {
			return 0, err
		}
	default:
		return 0, ErrPricing
	}
	if quantity < 1 || quantity > 10000 {
		return 0, ErrPricing
	}
	return quantity, nil
}

func mediaCharge(kind string) bool {
	return kind == "image" || kind == "video" || kind == "audio" || kind == "voice"
}

// Only historical snapshots round the final media charge up to a whole credit.
func roundChargeAmount(total int64, wholeCredits bool) int64 {
	const minorUnitsPerCredit = Scale
	if wholeCredits {
		return (total + minorUnitsPerCredit - 1) / minorUnitsPerCredit * minorUnitsPerCredit
	}
	return total
}

// Quote performs no upstream call and no balance mutation. Only the digest of
// the prompt is stored; task acceptance must repeat input authorization.
func (s *Service) Quote(ctx context.Context, actor string, in QuoteInput) (Quote, error) {
	var out Quote
	if !normalizeQuoteInput(&in) || in.Prompt == "" {
		return out, ErrInvalid
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		q, e := s.loadQuotePrice(ctx, tx, actor, in, len(in.InputVideoAssetIDs) > 0, newID())
		if e != nil {
			return e
		}
		references, e := q.referenceImages(tx, in)
		if e != nil {
			return e
		}
		inputs := EstimateInput{Input: in, ReferenceCount: &references, InputVideoAssetIDs: in.InputVideoAssetIDs}
		in.referenceMS, e = s.estimateReferenceDuration(tx, q, inputs)
		if e != nil {
			return e
		}
		if q.rule.Settlement == GatewaySettlement && q.rule.GatewayFixedRate == "" {
			return ErrMetered
		}
		if q.rule.Program != nil && q.rule.Program.Metered() {
			return ErrMetered
		}
		if q.rule.Unit == "token" {
			if enforced(q.mode) && q.media != nil && q.rule.Reserve == "" {
				return ErrPricing
			}
			return ErrMetered
		}
		out, e = saveQuote(tx, actor, in, q, references)
		return e
	})
	return out, e
}

type quotePrice struct {
	draftKey               *string
	frozen                 PriceSnapshot
	id                     string
	channelID              *string
	rule                   *Rule
	revision, mode, action string
	media                  *storefront.Execution
}

func normalizeQuoteInput(in *QuoteInput) bool {
	in.Prompt = strings.TrimSpace(in.Prompt)
	return validID(in.ModelID) &&
		(len(in.InputAudioAssetIDs) == 0 || len(in.InputAudioAssetIDs) == 1 && validID(in.InputAudioAssetIDs[0])) &&
		utf8.ValidString(in.Prompt) && utf8.RuneCountInString(in.Prompt) <= 10000
}

func (s *Service) loadQuotePrice(
	ctx context.Context, tx *gorm.DB, actor string, in QuoteInput, hasReferenceVideo bool, requestID string,
) (quotePrice, error) {
	if err := s.authorizeQuote(ctx, tx, actor, in); err != nil {
		return quotePrice{}, err
	}
	ctx = sales.WithActor(ctx, actor)
	action, media, route, err := s.quoteAction(ctx, tx, in, requestID)
	if err != nil {
		return quotePrice{}, err
	}
	frozen, err := FreezeSelectionTx(tx, in.ModelID, in.TemplateRevision, route)
	if err != nil {
		return quotePrice{}, err
	}
	if frozen.Status != "quoted" || frozen.Price == nil {
		return quotePrice{}, ErrPricing
	}
	policy, err := platform.Read(tx)
	if err != nil {
		return quotePrice{}, err
	}
	action = videoPricingAction(frozen.Price, action, hasReferenceVideo)
	rule := selectPriceRule(*frozen.Price, in.Parameters, action)
	if rule == nil {
		return quotePrice{}, ErrPricing
	}
	var channelID *string
	if route.ChannelModelID != "" {
		channelID = &route.ChannelModelID
	}
	if err := freezeSales(tx, &frozen, actor, in.ModelID); err != nil {
		return quotePrice{}, err
	}
	if _, err := saleFactor(frozen, rule); err != nil {
		return quotePrice{}, err
	}
	return quotePrice{frozen: frozen, id: requestID, channelID: channelID,
		rule: rule, revision: frozen.Price.ID, mode: policy.Policy.CreditBillingMode, action: action, media: media,
	}, nil
}

func (s *Service) quoteAction(ctx context.Context, tx *gorm.DB, in QuoteInput, requestID string) (string,
	*storefront.Execution, storefront.RouteSelection, error) {
	var row models.Published
	var empty storefront.RouteSelection
	err := tx.First(&row, "id=? AND enabled AND archived_at IS NULL", in.ModelID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", nil, empty, ErrPricing
	}
	if err != nil {
		return "", nil, empty, err
	}
	chat := row.TemplateID == models.ChatTemplateID
	avatar := row.TemplateID == models.DigitalHumanTemplateID
	if row.TemplateID == storefront.LogicalTemplate {
		var logical storefront.LogicalModel
		if err := tx.First(&logical, "model_id=? AND version=?", row.ID, row.Version).Error; err != nil {
			return "", nil, empty, err
		}
		chat = logical.Model.Kind == "chat"
		avatar = logical.Model.AvatarMode != ""
	}
	action := in.Action
	intent := models.RouteIntent{Seed: in.ScopeID, RequestID: requestID,
		PromptLength: utf8.RuneCountInString(in.Prompt),
		Parameters:   in.Parameters,
		Images:       len(in.InputAssetIDs), Videos: len(in.InputVideoAssetIDs),
		Audios: len(in.InputAudioAssetIDs), Action: action}
	if chat {
		if len(in.Parameters) != 0 || intent.Audios != 0 {
			return "", nil, empty, ErrInvalid
		}
		intent.Parameters = nil
		selected, err := s.Models.WithDB(tx).ResolveChatIntent(ctx, in.ModelID, in.TemplateRevision, intent)
		if action == "" {
			action = "inference"
		}
		return action, nil, selected.Route, err
	}
	resolved, err := s.Models.WithDB(tx).ResolveMediaIntent(ctx, in.ModelID, in.TemplateRevision, intent, avatar)
	if err != nil {
		return "", nil, empty, err
	}
	if resolved.Protocol.PromptLimit > 0 && len([]rune(in.Prompt)) > resolved.Protocol.PromptLimit {
		return "", nil, empty, ErrInvalid
	}
	if action == "" {
		action = "generation"
	}
	return action, &resolved, resolved.Route, nil
}

func (s *Service) validateEcommerceQuote(ctx context.Context, tx *gorm.DB, in QuoteInput) error {
	if in.ProductTool == "" {
		if in.ProductToolVersion != nil {
			return ErrInvalid
		}
		return nil
	}
	return s.Models.WithDB(tx).ValidateEcommerceSelection(ctx, in.ProductTool, in.ProductToolVersion,
		in.ModelID, in.TemplateRevision, in.Parameters)
}

func (s *Service) authorizeQuote(ctx context.Context, tx *gorm.DB, actor string, in QuoteInput) error {
	if _, err := scope.Resolve(tx, actor, in.ScopeID, scope.Write); err != nil {
		return err
	}
	if len(in.InputAudioAssetIDs) > 0 {
		if _, err := assets.ScopedAudioReference(tx, in.InputAudioAssetIDs[0], in.ScopeID); err != nil {
			if errors.Is(err, assets.ErrInvalid) {
				return ErrInvalid
			}
			return err
		}
	}
	return s.validateEcommerceQuote(ctx, tx, in)
}

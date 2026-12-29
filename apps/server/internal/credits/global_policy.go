package credits

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

const creditPolicyKey = "credit_pricing"

type GlobalPolicy struct {
	Version int64      `json:"version"`
	Policy  CostPolicy `json:"policy"`
}

type PolicyUpdate struct {
	GlobalPolicy
	IncludeDrafts bool   `json:"includeDrafts,omitempty"`
	Preview       string `json:"preview,omitempty"`
}

type PolicyModelPrice struct {
	PriceInput
	ModelID string `json:"modelId"`
	Name    string `json:"name"`
}

type SkippedPrice struct {
	Name    string `json:"name"`
	ModelID string `json:"modelId"`
	Reason  string `json:"reason"`
}

type PolicyPreview struct {
	Skipped []SkippedPrice     `json:"skipped,omitempty"`
	Models  []PolicyModelPrice `json:"models"`
	Preview string             `json:"preview"`
}

func readGlobalPolicy(tx *gorm.DB, lock string) (GlobalPolicy, error) {
	var row platform.Setting
	if err := tx.Clauses(clause.Locking{Strength: lock}).First(&row, "key=?", creditPolicyKey).Error; err != nil {
		return GlobalPolicy{}, err
	}
	result := GlobalPolicy{Version: row.Version}
	err := json.Unmarshal([]byte(row.Value), &result.Policy)
	return result, err
}

func (s *Service) PricingPolicy(ctx context.Context, actor string) (GlobalPolicy, error) {
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return GlobalPolicy{}, err
	}
	return readGlobalPolicy(tx, "SHARE")
}

// Resolve the version selected by the administrator, using the stored terms.
func resolveCostPolicy(tx *gorm.DB, policy *CostPolicy) error {
	if policy.GlobalVersion == 0 {
		return nil
	}
	setting, err := readGlobalPolicy(tx, "SHARE")
	if err != nil {
		return err
	}
	if setting.Version != policy.GlobalVersion {
		return ErrConflict
	}
	*policy = setting.Policy
	policy.GlobalVersion = setting.Version
	return nil
}

func applyGlobalRule(rule Rule, policy CostPolicy) (Rule, error) {
	if rule.Free || rule.CostUnit != "" || rule.Cost == nil || rule.Estimate != nil && rule.Estimate.Cost == nil {
		return rule, ErrCostMissing
	}
	c, err := convertPolicy(policy, nil)
	if err != nil {
		return rule, err
	}
	items := slices.Clone(rule.Items)
	for i := range items {
		items[i].SaleRate = ""
		items[i].SaleMoney = nil
		items[i].FixedCredits = false
	}
	rule.Items, err = markupCostItems(items, c)
	if err != nil {
		return rule, err
	}
	rule.GlobalVersion = policy.GlobalVersion
	rule.ReferenceImageRate = ""
	return saleRule(rule, c)
}

func compileGlobalRules(tx *gorm.DB, rules []Rule) error {
	var policy CostPolicy
	for i, r := range rules {
		if r.GlobalVersion == 0 {
			continue
		}
		if policy.GlobalVersion == 0 {
			policy.GlobalVersion = r.GlobalVersion
			if err := resolveCostPolicy(tx, &policy); err != nil {
				return err
			}
		}
		if r.GlobalVersion != policy.GlobalVersion {
			return ErrConflict
		}
		v, err := applyGlobalRule(r, policy)
		if err != nil {
			return err
		}
		rules[i] = v
	}
	return nil
}

func draftPriceRules(
	def models.PricingDefinition, draft gateway.SupplierCostDraft, policy CostPolicy, formal bool,
) ([]Rule, error) {
	tiers := make([]CostTier, 0, len(draft.Tiers))
	for _, d := range draft.Tiers {
		if formal && d.Unit == "token" && def.Kind != "chat" {
			return nil, ErrMetered
		}
		t := CostTier{Action: d.Action, When: d.When, Unit: d.Unit, Cost: d.Cost,
			Items: purchaseItems(d.Items), Settlement: d.Settlement}
		if d.EstimateCost != nil {
			t.Estimate = &VideoEstimateRule{Formula: d.EstimateCost.Formula, Cost: &d.EstimateCost.Cost}
		}
		tiers = append(tiers, t)
	}
	return buildCostRules(def, tiers, policy, nil)
}

func globalRevisions(def models.PricingDefinition, price *Price, policy CostPolicy) ([]Rule, error) {
	if price == nil || price.TemplateRevision != def.Revision {
		return nil, nil
	}
	rules := price.Rules
	if !slices.ContainsFunc(rules, func(r Rule) bool { return r.GlobalVersion != 0 }) {
		return nil, nil
	}
	for i, r := range rules {
		if r.GlobalVersion == 0 {
			continue
		}
		compiled, err := applyGlobalRule(r, policy)
		if err != nil {
			return nil, err
		}
		rules[i] = compiled
	}
	return rules, validateModelPrices(def, rules)
}

func (s *Service) policyPrices(tx *gorm.DB, policy CostPolicy, includeDrafts bool) (PolicyPreview, error) {
	out := PolicyPreview{Models: []PolicyModelPrice{}}
	defs, err := s.Models.WithDB(tx).PricingDefinitions(tx.Statement.Context)
	if err != nil {
		return out, err
	}
	var drafts map[string]gateway.SupplierCostDraft
	var formal bool
	if includeDrafts {
		drafts, err = gateway.SupplierDrafts(tx)
		if err != nil {
			return out, err
		}
		runtime, err := platform.Read(tx)
		if err != nil {
			return out, err
		}
		formal = enforced(runtime.Policy.CreditBillingMode)
	}
	for _, def := range defs {
		item := PriceModel{GatewayItem: gateway.GatewayItem{Model: def.PublicModel}}
		if err := item.readPublishedPrice(tx); err != nil {
			return out, err
		}
		rules, err := globalRevisions(def, item.Price, policy)
		if err != nil {
			return out, err
		}
		draft := drafts[def.ID]
		if item.Price == nil && len(draft.Tiers) > 0 && draft.TemplateRevision == def.Revision {
			rules, err = draftPriceRules(def, draft, policy, formal)
			if err != nil {
				out.Skipped = append(out.Skipped, SkippedPrice{Name: def.Name, ModelID: def.ID, Reason: err.Error()})
				continue
			}
		}
		if len(rules) > 0 {
			out.Models = append(out.Models, PolicyModelPrice{ModelID: def.ID, Name: def.Name,
				PriceInput: PriceInput{Version: item.Version, TemplateRevision: def.Revision, Rules: rules}})
		}
	}
	slices.SortFunc(out.Models, func(a, b PolicyModelPrice) int { return strings.Compare(a.ModelID, b.ModelID) })
	return out, nil
}

func (s *Service) UpdatePricingPolicy(
	ctx context.Context, actor string, in PolicyUpdate, publish bool,
) (PolicyPreview, error) {
	var out PolicyPreview
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		current, err := readGlobalPolicy(tx, "UPDATE")
		if err != nil {
			return err
		}
		if current.Version != in.Version {
			return ErrConflict
		}
		if in.Policy.GlobalVersion != 0 || in.Policy.PriceCurrency != "" && in.Policy.PriceCurrency != "credits" {
			return ErrConversion
		}
		if err = validateConversionUpdate(tx, in.Policy); err != nil {
			return err
		}
		next := in.Policy
		next.GlobalVersion = current.Version + 1
		out, err = s.policyPrices(tx, next, in.IncludeDrafts)
		if err != nil {
			return err
		}
		raw, err := json.Marshal([]any{next, in.IncludeDrafts, out})
		if err != nil {
			return err
		}
		hash := sha256.Sum256(raw)
		out.Preview = hex.EncodeToString(hash[:])
		if !publish {
			return nil
		}
		if in.Preview != out.Preview {
			return ErrConflict
		}
		return publishGlobalPolicy(tx, actor, in, out.Models)
	}, &sql.TxOptions{Isolation: sql.LevelSerializable})
	var conflict *pgconn.PgError
	if errors.As(err, &conflict) && (conflict.Code == "40001" || conflict.Code == "40P01") {
		return out, ErrConflict
	}
	return out, err
}

func publishGlobalPolicy(tx *gorm.DB, actor string, in PolicyUpdate, models []PolicyModelPrice) error {
	raw, err := json.Marshal(in.Policy)
	if err != nil {
		return err
	}
	update := map[string]any{"value": string(raw), "version": in.Version + 1, "updated_by": actor}
	if err := tx.Model(&platform.Setting{}).Where("key=?", creditPolicyKey).Updates(update).Error; err != nil {
		return err
	}
	for _, model := range models {
		if _, err := publishPriceTx(tx, actor, model.ModelID, model.PriceInput); err != nil {
			return err
		}
	}
	return tx.Create(&platform.Audit{SettingKey: creditPolicyKey, Version: in.Version + 1,
		ActorID: actor, PublicValue: string(raw)}).Error
}

// A listed receipt tariff must remain convertible after a global policy update.
// Publication reads the same settings row under a share lock.
func validateConversionUpdate(tx *gorm.DB, policy CostPolicy) error {
	conversion, err := convertPolicy(policy, nil)
	if err != nil || conversion.usd != nil {
		return err
	}
	var used int64
	err = tx.Table("published_models m").
		Joins("JOIN model_price_books b ON b.model_id=m.id").
		Joins("JOIN model_price_revisions p ON p.id=b.revision_id").
		Where("m.archived_at IS NULL AND p.rules->0->>'settlement'=?", GatewaySettlement).
		Where("COALESCE(p.rules->0->>'gatewayFixedRate','')=''").Count(&used).Error
	if err != nil {
		return err
	}
	if used > 0 {
		return ErrConversion
	}
	return nil
}

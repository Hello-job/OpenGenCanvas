package credits

import (
	"context"
	"opengencanvas.local/server/internal/gateway"
	"slices"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/models"
)

const maxGatewayReserveTiers = 300

type GatewayReserveTier struct {
	Size         string `json:"size"`
	Quality      string `json:"quality"`
	ReserveMinor string `json:"reserveMinor"`
}

type GatewayPriceInput struct {
	ReserveTiers     []GatewayReserveTier `json:"reserveTiers,omitempty"`
	ReserveMinor     string               `json:"reserveMinor,omitempty"`
	QuotaPerUSD      int64                `json:"quotaPerUsd,omitempty"`
	MultiplierBPS    int64                `json:"multiplierBps,omitempty"`
	Version          int64                `json:"version"`
	TemplateRevision string               `json:"templateRevision"`
	Mode             string               `json:"mode"`
	FixedMinor       string               `json:"fixedMinor,omitempty"`
}

func (in GatewayPriceInput) fixedRate() (string, error) {
	switch in.Mode {
	case "fixed":
		n, err := amount(in.FixedMinor, false)
		if err != nil || n == 0 {
			return "", ErrInvalid
		}
		return in.FixedMinor, nil
	case "free", "gateway":
		if in.FixedMinor != "" {
			return "", ErrInvalid
		}
		if in.Mode == "free" {
			return "0", nil
		}
		return "", nil
	default:
		return "", ErrInvalid
	}
}

// New receipt tariffs require explicit conversion terms. Existing imports may still change just the retail override.
func (s *Service) PublishGatewayPrice(ctx context.Context, actor, id string, in GatewayPriceInput) (Price, error) {
	var out Price
	if !validID(id) || in.Version < 0 || in.TemplateRevision == "" {
		return out, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		// Share the sync lock so that disabling a model and publishing cannot race.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(?)", int64(749082354)).Error; err != nil {
			return err
		}
		var row models.Published
		if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).
			First(&row, "id=? AND archived_at IS NULL", id).Error; err != nil {
			return ErrPricing
		}
		m, err := definition(tx, s.Models, id)
		if err != nil {
			return err
		}
		rate, err := in.fixedRate()
		if err != nil {
			return err
		}
		item := PriceModel{}
		item.Model.ID = id
		if err := item.readPublishedPrice(tx); err != nil {
			return err
		}
		rules, err := in.tariff(tx, m, item)
		if err != nil {
			return err
		}
		if err := applyGatewayRate(tx, m.ConnectionID, rate, rules); err != nil {
			return err
		}
		out, err = publishPriceTx(tx, actor, id, PriceInput{
			Version: in.Version, TemplateRevision: m.Revision, Rules: rules,
		})
		return err
	})
	return out, err
}

func applyGatewayRate(tx *gorm.DB, connectionID, rate string, rules []Rule) error {
	if len(rules) == 0 {
		return ErrPricing
	}
	if rate == "" {
		policy, err := readGlobalPolicy(tx, "SHARE")
		if err != nil {
			return err
		}
		conversion, err := convertPolicy(policy.Policy, nil)
		if err != nil || conversion.usd == nil {
			return ErrConversion
		}
		var conn models.Connection
		err = tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&conn, "id=?", connectionID).Error
		if err != nil {
			return err
		}
		if !conn.NewAPIReceipts {
			return ErrPricing
		}
	}
	for i := range rules {
		if rules[i].Settlement != GatewaySettlement {
			return ErrPricing
		}
		rules[i].GatewayFixedRate = rate
		rules[i].Free = rate == "0"
	}
	return nil
}

func (in GatewayPriceInput) conversionRules(model models.PublicModel) ([]Rule, error) {
	reserve, err := amount(in.ReserveMinor, false)
	if err != nil || reserve <= 0 || in.QuotaPerUSD <= 0 || in.QuotaPerUSD > MaxAmount ||
		in.MultiplierBPS <= 0 || in.MultiplierBPS > 1000000 {
		return nil, ErrInvalid
	}
	actions := []string{"generation"}
	if model.Kind == "chat" {
		actions = []string{"inference", "compaction"}
	}
	rules := make([]Rule, 0, len(actions))
	for _, action := range actions {
		rules = append(rules, Rule{Action: action, When: map[string]any{}, Unit: "request", Rate: in.ReserveMinor,
			Settlement: GatewaySettlement, GatewayQuotaPerUnit: in.QuotaPerUSD, GatewayMultiplierBPS: in.MultiplierBPS})
	}
	return in.appendReserveTiers(model, rules)
}

func (in GatewayPriceInput) appendReserveTiers(model models.PublicModel, rules []Rule) ([]Rule, error) {
	if len(in.ReserveTiers) == 0 {
		return rules, nil
	}
	if model.Kind != "image" || len(in.ReserveTiers) > maxGatewayReserveTiers {
		return nil, ErrInvalid
	}
	size, quality := reserveField(model, "size"), reserveField(model, "quality")
	seen := make(map[[2]string]bool, len(in.ReserveTiers))
	for _, tier := range in.ReserveTiers {
		key := [2]string{tier.Size, tier.Quality}
		when := map[string]any{"size": tier.Size, "quality": tier.Quality}
		n, err := amount(tier.ReserveMinor, false)
		if err != nil || n <= 0 || seen[key] || !gateway.ValidField(size, tier.Size) ||
			!gateway.ValidField(quality, tier.Quality) || !model.AllowsCombination(when) {
			return nil, ErrInvalid
		}
		seen[key] = true
		rule := rules[0]
		rule.When, rule.Rate = when, tier.ReserveMinor
		rules = append(rules, rule)
	}
	return rules, nil
}

func reserveField(model models.PublicModel, key string) models.Field {
	i := slices.IndexFunc(model.Fields, func(f models.Field) bool { return f.Key == key && f.Kind == "choices" })
	if i < 0 {
		return models.Field{}
	}
	return model.Fields[i]
}

func (in GatewayPriceInput) tariff(tx *gorm.DB, m models.PricingDefinition, item PriceModel) ([]Rule, error) {
	if item.Version != in.Version || m.Revision != in.TemplateRevision {
		return nil, ErrConflict
	}
	if in.ReserveMinor != "" || in.QuotaPerUSD != 0 || in.MultiplierBPS != 0 || len(in.ReserveTiers) != 0 {
		if !m.GatewayPricing || in.Mode != "gateway" {
			return nil, ErrInvalid
		}
		return in.conversionRules(m.PublicModel)
	}
	if item.Price == nil || item.Price.TemplateRevision != m.Revision {
		return nil, ErrConflict
	}
	if in.Mode == "gateway" && !m.GatewayPricing {
		return nil, ErrPricing
	}
	return item.Price.Rules, nil
}

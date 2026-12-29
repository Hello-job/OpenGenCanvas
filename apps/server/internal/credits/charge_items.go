package credits

import (
	"math/big"
	"slices"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

// Charge items supplement the base tariff. Sale is in ledger minor units;
// cost stays in the supplier currency of the tier.
type ChargeItem struct {
	SaleMoney        *ItemMoney `json:"saleMoney,omitempty"`
	FixedCredits     bool       `json:"fixedCredits,omitempty"`
	Included         int64      `json:"included,omitempty"`
	MinOutputSeconds int64      `json:"minOutputSeconds,omitempty"`
	Name             string     `json:"name"`
	Meter            string     `json:"meter"`
	SaleRate         string     `json:"saleRate,omitempty"`
	CostRate         string     `json:"costRate,omitempty"`
	Currency         string     `json:"currency,omitempty"`
}

const (
	refSeconds      = "reference_seconds"
	refFloorSeconds = "reference_floor_seconds"
	refImages       = "reference_images"
)

func (r Rule) automaticExtras() bool       { return r.AutoExtras || r.GlobalVersion != 0 }
func (r Rule) needsReferenceSeconds() bool { return needsReferenceSeconds(r.Program, r.Items) }
func needsReferenceSeconds(program *metering.Program, items []ChargeItem) bool {
	if program != nil && program.Uses("reference_seconds") {
		return true
	}
	return slices.ContainsFunc(items, func(i ChargeItem) bool {
		return i.Meter == refSeconds ||
			i.Meter == refFloorSeconds
	})
}

func validChargeItems(m models.PublicModel, fields map[string]models.Field, r Rule) bool {
	if len(r.Items) > 32 {
		return false
	}
	currency := ""
	if r.Cost != nil {
		currency = r.Cost.Currency
	}
	for _, item := range r.Items {
		if !gateway.ValidThresholds(item.Meter, item.Included, item.MinOutputSeconds, m, fields) {
			return false
		}
		if strings.TrimSpace(item.Name) == "" || utf8.RuneCountInString(item.Name) > 80 ||
			!gateway.ValidChargeMeter(m, fields, r.Action, item.Meter) || item.SaleRate == "" && item.CostRate == "" {
			return false
		}
		if item.SaleRate != "" {
			rate, err := amount(item.SaleRate, false)
			if err != nil || rate <= 0 || r.Free {
				return false
			}
		}
		if item.CostRate == "" {
			if item.Currency != "" {
				return false
			}
			continue
		}
		if (item.Currency != "CNY" && item.Currency != "USD") || gateway.CostValue(item.CostRate) == nil ||
			currency != "" && currency != item.Currency {
			return false
		}
		currency = item.Currency
	}
	return true
}

func itemQuantity(meter string, in QuoteInput, images int) (int64, error) {
	switch meter {
	case refImages:
		return int64(images), nil
	case "characters":
		return int64(utf8.RuneCountInString(in.Prompt)), nil
	case refSeconds, refFloorSeconds:
		if in.referenceMS == 0 && meter == refSeconds {
			return 0, nil
		}
		if in.referenceMS <= 0 || in.referenceMS > 10000000 {
			return 0, ErrMetered
		}
		ref := (in.referenceMS + 999) / 1000
		if meter == refSeconds {
			return ref, nil
		}
		output, err := requestedSeconds(in.Parameters["duration"])
		return max(ref, output) + output, err
	default:
		return meterQuantity(meter, in)
	}
}

func addCharge(base, extra int64, err error) (int64, error) {
	if err != nil {
		return 0, err
	}
	if extra < 0 || base < 0 || extra > MaxAmount-base {
		return 0, ErrPricing
	}
	return base + extra, nil
}

func itemTotals(items []ChargeItem, in QuoteInput, images int) (int64, *SupplierAmount, error) {
	var sale int64
	var total big.Rat
	currency := ""
	for _, item := range items {
		qty, applies, err := item.quantity(in, images)
		if err != nil {
			return 0, nil, err
		}
		if !applies {
			continue
		}
		if item.SaleRate != "" {
			rate, err := amount(item.SaleRate, false)
			if err != nil || qty > 0 && rate > (MaxAmount-sale)/qty {
				return 0, nil, ErrPricing
			}
			sale += qty * rate
		}
		if item.CostRate != "" {
			rate := gateway.CostValue(item.CostRate)
			if rate == nil {
				return 0, nil, ErrPricing
			}
			total.Add(&total, rate.Mul(rate, big.NewRat(qty, 1)))
			currency = item.Currency
		}
	}
	if currency == "" {
		return sale, nil, nil
	}
	decimal := strings.TrimRight(strings.TrimRight(total.FloatString(12), "0"), ".")
	return sale, &SupplierAmount{Currency: currency, Amount: decimal}, nil
}

func freezeChargeItems(
	tx *gorm.DB, in ExecutionInput, rule *Rule, frozen *PriceSnapshot, budget bool,
) (QuoteInput, error) {
	frozen.Supplier = nil
	sample := QuoteInput{Parameters: in.Parameters, Prompt: in.Prompt}
	if rule != nil {
		// A backup may price reference seconds even when the sale is a flat fee.
		needsDuration := rule.needsReferenceSeconds() || isSeedanceFormula(rule)
		hasChannelVideo := frozen.Channel != nil && len(in.InputVideoAssetIDs) > 0
		if needsDuration || hasChannelVideo {
			service := Service{Storage: in.Storage}
			ms, err := service.referenceVideoDuration(tx, in.ScopeID, in.InputVideoAssetIDs, true)
			if err != nil {
				return QuoteInput{}, err
			}
			if needsDuration && len(in.InputVideoAssetIDs) > 0 && ms == 0 {
				return QuoteInput{}, ErrMetered
			}
			sample.referenceMS = ms
			if hasChannelVideo {
				frozen.Channel.ReferenceVideoMS = &ms
			}
		}
		sale, cost, err := itemTotals(rule.Items, sample, in.ReferenceImages)
		if err != nil {
			return QuoteInput{}, err
		}
		if err := frozen.freezeItemSales(rule, sample, in.ReferenceImages); err != nil {
			return QuoteInput{}, err
		}
		frozen.AdditionalSale = sale
		frozen.AutoExtras = rule.automaticExtras()
		if !budget {
			frozen.Supplier = supplierMeter(*rule, sample, in.ReferenceImages, cost)
		}
	}
	return sample, nil
}

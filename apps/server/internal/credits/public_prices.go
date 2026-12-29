package credits

import (
	"encoding/json"
	"math/big"
	"strconv"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/sales"
)

// Project retail tiers without creating orders. The model catalog attaches only
// tiers reached by its normal permission, health, action and coverage checks.
func CatalogPrices(
	db *gorm.DB, g *sales.Group, raw map[string]json.RawMessage,
) (map[string][]models.PublicPrice, error) {
	out := make(map[string][]models.PublicPrice, len(raw))
	var policy *GlobalPolicy
	for id, data := range raw {
		var rules []Rule
		if err := json.Unmarshal(data, &rules); err != nil {
			return nil, err
		}
		f := PriceSnapshot{Sales: terms(g, id)}
		tiers := make([]models.PublicPrice, len(rules))
		for i, r := range rules {
			if r.Settlement == GatewaySettlement && r.GatewayFixedRate == "" && policy == nil {
				p, err := readGlobalPolicy(db, "SHARE")
				if err != nil {
					return nil, err
				}
				policy = &p
			}
			f.GatewayPolicy = policy
			tier, err := retailTier(f, &r)
			// An unusable tier must never be presented as free or a known delivery price.
			if err == nil {
				tiers[i] = tier
			}
		}
		out[id] = tiers
	}
	return out, nil
}
func retailTier(f PriceSnapshot, r *Rule) (models.PublicPrice, error) {
	t := models.PublicPrice{Unit: r.Unit, Action: r.Action, When: r.When, Extras: r.ReferenceImageRate != ""}
	if r.Program != nil {
		return retailExpression(f, r, t)
	}
	for _, item := range r.Items {
		if item.SaleRate != "" {
			t.Extras = true
			unit, err := item.retailUnit(f, r)
			if err != nil {
				return t, err
			}
			n, err := roundedMinorUnits(unit)
			if err != nil {
				return t, err
			}
			t.Items = append(t.Items, models.PublicPriceItem{
				Meter: item.Meter, Amount: strconv.FormatInt(n, 10),
				Included: item.Included, MinOutputSeconds: item.MinOutputSeconds})
		}
	}
	if r.Settlement == GatewaySettlement && r.GatewayFixedRate == "" {
		v, e := groupedText(f, r, r.Rate)
		t.Reserve = v
		return t, e
	}
	if r.Unit != "token" {
		n, e := fixedPriceAmount(r, 1, 0)
		if e != nil {
			return t, e
		}
		n, e = groupedFixed(f, r, n, 1, 0)
		t.Amount = strconv.FormatInt(n, 10)
		return t, e
	}
	if r.Reserve != "" {
		v, e := groupedText(f, r, r.Reserve)
		if e != nil {
			return t, e
		}
		t.Reserve = v
	}
	if r.Settlement == APIMartBilledUSD && t.Reserve != "" {
		return t, nil
	}
	factor, err := saleFactor(f, r)
	if err != nil {
		return t, err
	}
	rates, ok := exactRates(r)
	if !ok {
		return t, ErrPricing
	}
	for i, dst := range []*string{&t.Input, &t.Output, &t.Cached} {
		value := new(big.Rat).Mul(rates[i], big.NewRat(tokensPerRate, 1))
		n, e := roundedMinorUnits(value.Mul(value, factor))
		if e != nil {
			return t, e
		}
		*dst = strconv.FormatInt(n, 10)
	}
	return t, nil
}

func retailExpression(f PriceSnapshot, r *Rule, t models.PublicPrice) (models.PublicPrice, error) {
	if r.Reserve == "" {
		return t, nil
	}
	var err error
	t.Reserve, err = groupedText(f, r, r.Reserve)
	return t, err
}

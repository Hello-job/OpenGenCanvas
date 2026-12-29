package credits

import (
	"errors"
	"math/big"
	"regexp"
	"strconv"

	"opengencanvas.local/server/internal/gateway"
)

var (
	ErrCostInputs  = errors.New("invalid_credit_cost_inputs")
	ErrCostMissing = errors.New("supplier_cost_required")
	ErrConversion  = errors.New("invalid_credit_conversion")
)

var markupDecimal = regexp.MustCompile(`^(0|[1-9][0-9]{0,3})(\.[0-9]{1,2})?$`)

type CostPolicy struct {
	GlobalVersion int64  `json:"globalVersion,omitempty"`
	MarkupPercent string `json:"markupPercent"`
	CNYPerCredit  string `json:"cnyPerCredit"`
	CNYPerUSD     string `json:"cnyPerUsd,omitempty"`
	PriceCurrency string `json:"priceCurrency,omitempty"`
}

type IndependentPrice struct {
	Unit   string      `json:"unit"`
	Rate   string      `json:"rate"`
	Tokens *TokenRates `json:"tokens,omitempty"`
}

type CostTier struct {
	Items       []ChargeItem          `json:"items,omitempty"`
	Independent *IndependentPrice     `json:"independent,omitempty"`
	Reserve     string                `json:"reserve,omitempty"`
	Action      string                `json:"action"`
	When        map[string]any        `json:"when"`
	Unit        string                `json:"unit"`
	Cost        gateway.SupplierRates `json:"cost"`
	Estimate    *VideoEstimateRule    `json:"estimate,omitempty"`
	Settlement  string                `json:"settlement,omitempty"`
}

type costConversion struct {
	credit, usd, markup *big.Rat
	policy              CostPolicy
}

func markupValue(s string) *big.Rat {
	if !markupDecimal.MatchString(s) {
		return nil
	}
	r := gateway.CostValue(s)
	if r.Cmp(big.NewRat(1000, 1)) > 0 {
		return nil
	}
	return r
}

func convertPolicy(policy CostPolicy, override *string) (costConversion, error) {
	c := costConversion{
		credit: gateway.CostValue(policy.CNYPerCredit), markup: markupValue(policy.MarkupPercent), policy: policy,
	}
	switch policy.PriceCurrency {
	case "", "credits", "USD", "CNY":
	default:
		return c, ErrConversion
	}
	if c.credit == nil || c.credit.Sign() <= 0 || c.markup == nil {
		return c, ErrConversion
	}
	if policy.CNYPerUSD != "" {
		c.usd = gateway.CostValue(policy.CNYPerUSD)
		if c.usd == nil || c.usd.Sign() <= 0 {
			return c, ErrConversion
		}
	}
	if policy.PriceCurrency == "USD" && c.usd == nil {
		return c, ErrConversion
	}
	if override != nil {
		c.markup = markupValue(*override)
		if c.markup == nil {
			return c, ErrConversion
		}
	}
	return c, nil
}

func (c costConversion) cnyFactor(currency string) (*big.Rat, error) {
	factor := new(big.Rat).Quo(c.markup, big.NewRat(100, 1))
	factor.Add(factor, big.NewRat(1, 1))
	if currency == "USD" {
		if c.usd == nil {
			return nil, ErrConversion
		}
		factor.Mul(factor, c.usd)
	}
	return factor, nil
}

func saleRule(r Rule, c costConversion) (Rule, error) {
	if r.Free || r.CostUnit != "" {
		return r, nil
	}
	var err error
	r.Estimate, err = convertVideoEstimate(r.Estimate, c)
	if err != nil {
		return r, err
	}
	if r.Cost == nil || r.ReferenceImageRate != "" && r.Cost.ReferenceImage == "" {
		return r, ErrCostMissing
	}
	cost := *r.Cost
	if !cost.Valid(r.Unit) {
		return r, ErrCostInputs
	}
	factor, err := c.cnyFactor(cost.Currency)
	if err != nil {
		return r, err
	}
	if r.Settlement == APIMartBilledUSD {
		if cost.Currency != "USD" {
			return r, ErrCostInputs
		}
		multiplier := new(big.Rat).Quo(factor, c.credit)
		r.BillMinorPerUSD, err = roundedCurrency(multiplier.Mul(multiplier, big.NewRat(Scale, 1)))
		if err != nil {
			return r, err
		}
	}
	if c.policy.PriceCurrency == "" || c.policy.PriceCurrency == "credits" {
		r.Sale = nil
		factor.Quo(factor, c.credit).Mul(factor, big.NewRat(Scale, 1))
		return compileRates(r, cost, factor)
	}
	if c.policy.PriceCurrency == "USD" {
		factor.Quo(factor, c.usd)
	}
	prices, err := convertRates(cost, r.Unit, factor, roundedCurrency)
	if err != nil {
		return r, err
	}
	prices.Currency = c.policy.PriceCurrency
	r.AutoExtras = len(r.Items) > 0
	r.Sale = &CurrencySale{Rates: prices, CNYPerCredit: c.policy.CNYPerCredit, CNYPerUSD: c.policy.CNYPerUSD}
	return r, nil
}

func markupCostItems(items []ChargeItem, c costConversion) ([]ChargeItem, error) {
	if len(items) == 0 {
		return nil, nil
	}
	result := make([]ChargeItem, 0, len(items))
	for _, item := range items {
		rate := gateway.CostValue(item.CostRate)
		if rate == nil || item.SaleRate != "" {
			return nil, ErrCostInputs
		}
		factor, err := c.cnyFactor(item.Currency)
		if err != nil {
			return nil, err
		}
		minor, err := roundedMinorUnits(rate.Mul(rate, factor).Mul(rate, big.NewRat(Scale, 1)).Quo(rate, c.credit))
		if err != nil {
			return nil, err
		}
		if minor > 0 {
			item.SaleRate = strconv.FormatInt(minor, 10)
		}
		result = append(result, item)
	}
	return result, nil
}

func convertVideoEstimate(r *VideoEstimateRule, c costConversion) (*VideoEstimateRule, error) {
	if r == nil || r.Cost == nil {
		return r, nil
	}
	if !r.Cost.Valid("second") {
		return nil, ErrCostInputs
	}
	factor, err := c.cnyFactor(r.Cost.Currency)
	if err != nil {
		return nil, err
	}
	factor.Quo(factor, c.credit).Mul(factor, big.NewRat(Scale, 1))
	converted, err := compileRates(Rule{Unit: "second"}, *r.Cost, factor)
	if err != nil {
		return nil, err
	}
	out := *r
	out.Rate = converted.Rate
	return &out, nil
}

func convertRates(r gateway.SupplierRates,
	unit string, factor *big.Rat, format func(*big.Rat) (string, error),
) (gateway.SupplierRates, error) {
	convert := func(value string) (string, error) {
		rate := r.Amount(value)
		return format(rate.Mul(rate, factor))
	}
	out := gateway.SupplierRates{}
	if unit != "token" {
		var err error
		out.Rate, err = convert(r.Rate)
		if err == nil && r.ReferenceImage != "" {
			out.ReferenceImage, err = convert(r.ReferenceImage)
		}
		return out, err
	}
	input, err := convert(r.Input)
	if err != nil {
		return out, err
	}
	output, err := convert(r.Output)
	if err != nil {
		return out, err
	}
	out.Input, out.Output = input, output
	if r.CachedInput != nil {
		cached, err := convert(*r.CachedInput)
		if err != nil {
			return out, err
		}
		out.CachedInput = &cached
	}
	return out, nil
}

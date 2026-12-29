package credits

import (
	"math/big"
	"strconv"
	"strings"

	"opengencanvas.local/server/internal/gateway"
)

// CurrencySale retains the original money rate and the exchange terms of the price revision.
type CurrencySale struct {
	Rates        gateway.SupplierRates `json:"rates"`
	CNYPerCredit string                `json:"cnyPerCredit"`
	CNYPerUSD    string                `json:"cnyPerUsd,omitempty"`
}

func (s CurrencySale) minorMultiplier() (*big.Rat, error) {
	credit := gateway.CostValue(s.CNYPerCredit)
	if credit == nil || credit.Sign() <= 0 {
		return nil, ErrConversion
	}
	factor := new(big.Rat).Quo(big.NewRat(Scale, 1), credit)
	if s.CNYPerUSD != "" || s.Rates.Currency == "USD" {
		usd := gateway.CostValue(s.CNYPerUSD)
		if usd == nil || usd.Sign() <= 0 {
			return nil, ErrConversion
		}
		if s.Rates.Currency == "USD" {
			factor.Mul(factor, usd)
		}
	}
	return factor, nil
}

func compileCurrency(r Rule) (Rule, error) {
	if r.Free || !r.Sale.Rates.Valid(r.Unit) {
		return r, ErrCostInputs
	}
	factor, err := r.Sale.minorMultiplier()
	if err != nil {
		return r, err
	}
	return compileRates(r, r.Sale.Rates, factor)
}

func compileRates(r Rule, rates gateway.SupplierRates, multiplier *big.Rat) (Rule, error) {
	out, err := convertRates(rates, r.Unit, multiplier, func(value *big.Rat) (string, error) {
		n, err := roundedMinorUnits(value)
		if err != nil {
			return "", ErrCostInputs
		}
		return strconv.FormatInt(n, 10), nil
	})
	if err != nil {
		return r, err
	}
	if r.Unit == "token" {
		r.Rate = "0"
		r.Tokens = &TokenRates{Input: out.Input, Output: out.Output, CachedInput: out.CachedInput}
	} else {
		r.Rate, r.Tokens = out.Rate, nil
	}
	r.ReferenceImageRate = out.ReferenceImage
	return r, nil
}

func roundUp(value *big.Rat) *big.Int {
	var remainder big.Int
	integer, _ := new(big.Int).QuoRem(value.Num(), value.Denom(), &remainder)
	if remainder.Sign() > 0 {
		integer.Add(integer, big.NewInt(1))
	}
	return integer
}

func roundedMinorUnits(value *big.Rat) (int64, error) {
	integer := roundUp(value)
	if value.Sign() < 0 || !integer.IsInt64() || integer.Int64() > MaxAmount {
		return 0, ErrPricing
	}
	return integer.Int64(), nil
}

func roundedCurrency(value *big.Rat) (string, error) {
	scale := big.NewRat(1_000_000_000_000, 1)
	units := roundUp(new(big.Rat).Mul(value, scale))
	exact := new(big.Rat).SetFrac(units, scale.Num())
	rate := strings.TrimRight(strings.TrimRight(exact.FloatString(12), "0"), ".")
	if gateway.CostValue(rate) == nil {
		return "", ErrCostInputs
	}
	return rate, nil
}

func fixedCurrencyAmount(s CurrencySale, quantity int64, referenceImages int) (int64, error) {
	v, err := s.fixedValue(quantity, referenceImages)
	if err != nil {
		return 0, err
	}
	return roundedMinorUnits(v)
}
func (s CurrencySale) fixedValue(quantity int64, referenceImages int) (*big.Rat, error) {
	rate := gateway.CostValue(s.Rates.Rate)
	factor, err := s.minorMultiplier()
	if err != nil || rate == nil || rate.Sign() == 0 && s.Rates.ReferenceImage == "" {
		return nil, ErrPricing
	}
	total := rate.Mul(rate, big.NewRat(quantity, 1))
	if s.Rates.ReferenceImage != "" {
		additional := gateway.CostValue(s.Rates.ReferenceImage)
		if additional == nil || additional.Sign() <= 0 {
			return nil, ErrPricing
		}
		total.Add(total, additional.Mul(additional, big.NewRat(int64(referenceImages), 1)))
	}
	return total.Mul(total, factor), nil
}

func (s CurrencySale) terms() [3]string {
	terms := [3]string{s.Rates.Currency, gateway.CostValue(s.CNYPerCredit).RatString(), ""}
	if s.Rates.Currency == "USD" {
		terms[2] = gateway.CostValue(s.CNYPerUSD).RatString()
	}
	return terms
}

func compileSaleRules(rules []Rule) error {
	var terms [3]string
	for i, rule := range rules {
		if err := compileItemSales(rule.Items); err != nil {
			return err
		}
		current := [3]string{"credits", "", ""}
		if rule.CostUnit != "" {
			if rule.Sale != nil {
				return ErrConversion
			}
			continue
		}
		if rule.Sale != nil {
			var err error
			rules[i], err = compileCurrency(rule)
			if err != nil {
				return err
			}
			current = rule.Sale.terms()
		}
		if rule.Free || rule.GlobalVersion != 0 {
			continue
		}
		if terms[0] != "" && terms != current {
			return ErrConversion
		}
		terms = current
	}
	return nil
}

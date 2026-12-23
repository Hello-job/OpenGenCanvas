package gateway

import (
	"math/big"
	"regexp"
)

var moneyDecimal = regexp.MustCompile(`^(0|[1-9][0-9]{0,12})(\.[0-9]{1,12})?$`)

// SupplierRates retains the entered currency rate and its Token basis.
type SupplierRates struct {
	Currency       string  `json:"currency"`
	TokenBasis     string  `json:"tokenBasis,omitempty"`
	Rate           string  `json:"rate,omitempty"`
	ReferenceImage string  `json:"referenceImage,omitempty"`
	Input          string  `json:"input,omitempty"`
	Output         string  `json:"output,omitempty"`
	CachedInput    *string `json:"cachedInput,omitempty"`
}

func CostValue(s string) *big.Rat {
	if !moneyDecimal.MatchString(s) {
		return nil
	}
	n, _ := new(big.Rat).SetString(s)
	return n
}

func (r SupplierRates) Valid(unit string) bool {
	if r.Currency != "USD" && r.Currency != "CNY" {
		return false
	}
	if unit != "token" {
		return r.TokenBasis == "" && CostValue(r.Rate) != nil &&
			(r.ReferenceImage == "" || unit == "request" && PositiveCost(r.ReferenceImage)) &&
			r.Input == "" && r.Output == "" && r.CachedInput == nil
	}
	if r.TokenBasis != "" && r.TokenBasis != "per_million" && r.TokenBasis != "tokens_per_currency" {
		return false
	}
	return r.Rate == "" && r.ReferenceImage == "" && r.Amount(r.Input) != nil && r.Amount(r.Output) != nil &&
		(r.CachedInput == nil || r.Amount(*r.CachedInput) != nil)
}

func PositiveCost(value string) bool {
	rate := CostValue(value)
	return rate != nil && rate.Sign() > 0
}

func (r SupplierRates) Amount(value string) *big.Rat {
	rate := CostValue(value)
	if r.TokenBasis == "tokens_per_currency" && rate != nil {
		if rate.Sign() <= 0 {
			return nil
		}
		rate.Quo(big.NewRat(1_000_000, 1), rate)
	}
	return rate
}

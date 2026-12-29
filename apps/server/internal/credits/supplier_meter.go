package credits

import (
	"math/big"
	"strings"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
)

type SupplierMeter struct {
	Expression   *metering.Frozen      `json:"expression,omitempty"`
	Additional   *SupplierAmount       `json:"additional,omitempty"`
	Unit         string                `json:"unit"`
	Rates        gateway.SupplierRates `json:"rates"`
	Quantity     int64                 `json:"quantity,omitempty"`
	References   int                   `json:"references,omitempty"`
	BilledOutput bool                  `json:"billedOutput,omitempty"`
}

type SupplierAmount struct {
	Currency string `json:"currency"`
	Amount   string `json:"amount"`
}

func supplierMeter(r Rule, in QuoteInput, references int, extra *SupplierAmount) *SupplierMeter {
	if r.Cost == nil {
		if extra == nil {
			return nil
		}
		return &SupplierMeter{Additional: extra}
	}
	unit := r.supplierUnit()
	billedOutput := unit == "token" && r.Settlement == APIMartBilledTokens && r.CostUnit == ""
	return newSupplierMeter(unit, *r.Cost, r.Program, billedOutput, in, references, extra)
}

func newSupplierMeter(unit string, rates gateway.SupplierRates, program *metering.Program, billedOutput bool,
	in QuoteInput, references int, extra *SupplierAmount) *SupplierMeter {
	m := &SupplierMeter{Unit: unit, Rates: rates, References: references, Additional: extra, BilledOutput: billedOutput}
	if program != nil {
		m.Expression = freezeProgram(program, in, references)
		return m
	}
	if unit != "token" {
		var err error
		m.Quantity, err = meterQuantity(unit, in)
		if err != nil {
			return nil
		}
	}
	return m
}

func (m *SupplierMeter) estimate(u TokenUsage) *SupplierAmount {
	if m == nil {
		return nil
	}
	if m.Unit == "" {
		return m.Additional
	}
	if m.Expression != nil {
		v, err := m.Expression.Final(u.facts())
		if err != nil {
			return nil
		}
		decimal := strings.TrimRight(strings.TrimRight(v.FloatString(18), "0"), ".")
		return &SupplierAmount{Currency: m.Rates.Currency, Amount: decimal}
	}
	if !m.Rates.Valid(m.Unit) {
		return nil
	}
	var total big.Rat
	if m.Unit == "token" {
		// A supplier that charges only for output can report just the output counter.
		outputOnly := m.Rates.Amount(m.Rates.Input).Sign() == 0 &&
			(m.Rates.CachedInput == nil || m.Rates.Amount(*m.Rates.CachedInput).Sign() == 0)
		if m.BilledOutput || outputOnly && u.Input == nil && u.CachedInput == nil {
			if u.Output == nil || *u.Output <= 0 {
				return nil
			}
			zero := int64(0)
			u = TokenUsage{Input: &zero, Output: u.Output}
		}
		value, err := tokenCurrencyCost(m.Rates, u)
		if err != nil {
			return nil
		}
		total.Set(value)
	} else {
		total.Mul(gateway.CostValue(m.Rates.Rate), big.NewRat(m.Quantity, 1))
		if m.Rates.ReferenceImage != "" {
			total.Add(&total, new(big.Rat).Mul(gateway.CostValue(m.Rates.ReferenceImage),
				big.NewRat(int64(m.References), 1)))
		}
	}
	if m.Additional != nil {
		extra, ok := new(big.Rat).SetString(m.Additional.Amount)
		if !ok || m.Additional.Currency != m.Rates.Currency {
			return nil
		}
		total.Add(&total, extra)
	}
	decimal := strings.TrimRight(strings.TrimRight(total.FloatString(18), "0"), ".")
	return &SupplierAmount{Currency: m.Rates.Currency, Amount: decimal}
}

// Profit uses the rounded amount the customer would pay, including item charges.
func previewMargin(policy CostPolicy, minor int64, supplier *SupplierAmount) *PriceMargin {
	if supplier == nil {
		return nil
	}
	cost, ok := new(big.Rat).SetString(supplier.Amount)
	credit := gateway.CostValue(policy.CNYPerCredit)
	if !ok || credit == nil || credit.Sign() <= 0 {
		return nil
	}
	if supplier.Currency == "USD" {
		usd := gateway.CostValue(policy.CNYPerUSD)
		if usd == nil || usd.Sign() <= 0 {
			return nil
		}
		cost.Mul(cost, usd)
	}
	revenue := new(big.Rat).Mul(big.NewRat(minor, Scale), credit)
	profit := new(big.Rat).Sub(revenue, cost)
	out := &PriceMargin{cost: cost, profit: profit, RevenueCNY: moneyText(revenue), ProfitCNY: moneyText(profit)}
	if revenue.Sign() > 0 {
		pct := new(big.Rat).Quo(profit, revenue)
		out.Percent = pct.Mul(pct, big.NewRat(100, 1)).FloatString(2)
	}
	return out
}

func moneyText(value *big.Rat) string {
	return strings.TrimRight(strings.TrimRight(value.FloatString(12), "0"), ".")
}

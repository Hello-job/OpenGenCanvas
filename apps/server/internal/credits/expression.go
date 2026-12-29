package credits

import (
	"math/big"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

// Reject constant amounts the wallet can never authorize, independently of
// the request examples used to check variable availability. Variable limits are
// checked again against each actual request, before dispatch.
func validSaleProgram(m models.PricingDefinition, r Rule) bool {
	schema := gateway.ProgramSchema(m)
	p := r.Program
	if m.Provider == "logical" || p.Validate(schema) != nil {
		return false
	}
	constant := func(src string) bool {
		term := metering.Program{Formula: src}
		for name := range schema.Request {
			if name != "request" && term.Uses(name) {
				return false
			}
		}
		return true
	}
	if !p.Metered() {
		if !constant(p.Formula) {
			return true
		}
		_, err := expressionAmount(metering.Value(p.Formula, schema.Request))
		return err == nil
	}
	cap, err := amount(r.Reserve, false)
	if err != nil || cap <= 0 {
		return false
	}
	if constant(p.Hold) {
		cap, err = expressionReserve(r, &metering.Frozen{Program: *p, Request: schema.Request})
		if err != nil {
			return false
		}
	}
	if p.Estimate != "" && constant(p.Estimate) {
		v, err := expressionAmount(metering.Value(p.Estimate, schema.Request))
		return err == nil && v <= cap
	}
	return true
}

func validateExpressionRule(m models.PublicModel, fields map[string]models.Field, r Rule) error {
	if !slices.Contains(gateway.BillableActions(m), r.Action) {
		return ErrInvalid
	}
	if r.Program == nil || r.Unit != "expression" || r.Rate != "0" || r.Free || r.Tokens != nil || r.Cost != nil ||
		r.CostUnit != "" || r.Sale != nil || r.Estimate != nil || r.Settlement != "" || len(r.Items) != 0 ||
		r.ReferenceImageRate != "" ||
		r.AutoExtras || r.GlobalVersion != 0 || r.BillMinorPerUSD != "" || !m.AllowsCombination(r.When) {
		return ErrInvalid
	}
	for k, v := range r.When {
		if !gateway.ValidField(fields[k], v) {
			return ErrInvalid
		}
	}
	if r.Program.Metered() {
		n, e := amount(r.Reserve, false)
		if e != nil || n <= 0 {
			return ErrInvalid
		}
		return nil
	}
	if r.Reserve != "" {
		return ErrInvalid
	}
	return nil
}

func freezeProgram(p *metering.Program, in QuoteInput, refs int) *metering.Frozen {
	f := metering.Facts{"request": "1", "images": strconv.Itoa(refs),
		"characters":        strconv.Itoa(utf8.RuneCountInString(strings.TrimSpace(in.Prompt))),
		"reference_seconds": strconv.FormatInt((in.referenceMS+999)/1000, 10)}
	if n, e := requestedSeconds(in.Parameters["duration"]); e == nil {
		f["duration"] = strconv.FormatInt(n, 10)
	}
	for k, v := range in.Parameters {
		key := "param_" + k
		if !p.Uses(key) {
			continue
		}
		switch n := v.(type) {
		case float64:
			f[key] = strconv.FormatFloat(n, 'f', -1, 64)
		case bool:
			f[key] = "0"
			if n {
				f[key] = "1"
			}
		}
	}
	return &metering.Frozen{Program: *p, Request: f}
}

func (u TokenUsage) facts() metering.Facts {
	f := metering.Facts{}
	for key, v := range u.Meters {
		if strings.HasPrefix(key, "usage_") {
			f[key] = v
		}
	}
	for k, n := range map[string]*int64{"input_tokens": u.Input, "output_tokens": u.Output,
		"cached_tokens": u.CachedInput, "total_tokens": u.Total} {
		if n != nil {
			f[k] = strconv.FormatInt(*n, 10)
		}
	}
	if u.Input != nil && u.CachedInput != nil && *u.CachedInput > *u.Input {
		return nil
	}
	// Only apply the write premium to explicitly reported writes. Other
	// uncached tokens still incur the ordinary input charge.
	if u.Input != nil && u.CachedInput != nil {
		f["cache_write_tokens"] = "0"
		if u.CacheWrite != nil {
			if *u.CacheWrite < 0 || *u.CacheWrite > *u.Input-*u.CachedInput {
				return nil
			}
			f["cache_write_tokens"] = strconv.FormatInt(*u.CacheWrite, 10)
		}
	}
	return f
}

// Programs are authored in credits. The ledger stores integer minor units.
func expressionAmount(v *big.Rat, err error) (int64, error) {
	if err != nil || v == nil {
		return 0, ErrPricing
	}
	return roundedMinorUnits(v.Mul(v, big.NewRat(Scale, 1)))
}

func expressionReserve(r Rule, f *metering.Frozen) (int64, error) {
	limit, err := amount(r.Reserve, false)
	if err != nil || limit <= 0 {
		return 0, ErrPricing
	}
	if f.Program.Hold == "" {
		return limit, nil
	}
	n, err := expressionAmount(metering.Value(f.Program.Hold, f.Request))
	if err != nil || n > limit {
		return 0, ErrPricing
	}
	return n, nil
}

func expressionEstimate(r Rule, in QuoteInput, refs int, project usageProjection, out *Estimate) error {
	f := freezeProgram(r.Program, in, refs)
	n, err := expressionReserve(r, f)
	if err != nil {
		return err
	}
	out.Reserve = strconv.FormatInt(n, 10)
	var estimate int64
	switch {
	case f.Program.Estimate != "":
		estimate, err = expressionAmount(metering.Value(f.Program.Estimate, f.Request))
		if err != nil || estimate > n {
			return ErrPricing
		}
	case project != nil:
		// Projected counters are never included in a frozen quote or settlement.
		estimate, err = expressionAmount(f.Final(project(f.Request)))
		if err != nil || estimate > n {
			out.Amount, out.ReserveOnly = out.Reserve, true
			return nil
		}
	default:
		out.Amount, out.ReserveOnly = out.Reserve, true
		return nil
	}
	out.Amount, out.Estimated = strconv.FormatInt(estimate, 10), true
	return nil
}

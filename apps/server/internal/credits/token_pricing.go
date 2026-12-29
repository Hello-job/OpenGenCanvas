package credits

import (
	"encoding/json"
	"math/big"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
)

const tokensPerRate = 1_000_000

type TokenUsage struct {
	Total       *int64         `json:"total,omitempty"`
	Meters      metering.Facts `json:"meters,omitempty"`
	Input       *int64         `json:"input"`
	Output      *int64         `json:"output"`
	CachedInput *int64         `json:"cachedInput,omitempty"`
	CacheWrite  *int64         `json:"cacheWrite,omitempty"`
}

func (r TokenRates) rates() (input, output, cached int64, ok bool) {
	in, err := amount(r.Input, false)
	if err != nil {
		return 0, 0, 0, false
	}
	out, err := amount(r.Output, false)
	if err != nil {
		return 0, 0, 0, false
	}
	hit := in
	if r.CachedInput != nil {
		hit, err = amount(*r.CachedInput, false)
	}
	return in, out, hit, err == nil && (in > 0 || out > 0 || hit > 0)
}

func (r TokenRates) valid() bool {
	_, _, _, ok := r.rates()
	return ok
}

func tokenAmount(r TokenRates, usage TokenUsage) (int64, error) {
	inPrice, outPrice, cachedPrice, ok := r.rates()
	if !ok {
		return 0, ErrPricing
	}
	input, cached, output, err := tokenQuantities(usage, inPrice != cachedPrice)
	if err != nil {
		return 0, err
	}
	var total, term big.Int
	total.Mul(big.NewInt(input), big.NewInt(inPrice))
	total.Add(&total, term.Mul(big.NewInt(cached), big.NewInt(cachedPrice)))
	total.Add(&total, term.Mul(big.NewInt(output), big.NewInt(outPrice)))
	total.Add(&total, big.NewInt(tokensPerRate-1)).Quo(&total, big.NewInt(tokensPerRate))
	if !total.IsInt64() || total.Int64() > MaxAmount {
		return 0, ErrPricing
	}
	return total.Int64(), nil
}

func tokenQuantities(usage TokenUsage, cacheRateDiffers bool) (input, cached, output int64, err error) {
	if usage.Input == nil || usage.Output == nil || *usage.Input < 0 || *usage.Output < 0 {
		return 0, 0, 0, ErrPricing
	}
	if usage.CachedInput != nil {
		cached = *usage.CachedInput
	} else if cacheRateDiffers && *usage.Input > 0 {
		return 0, 0, 0, ErrPricing
	}
	if cached < 0 || cached > *usage.Input {
		return 0, 0, 0, ErrPricing
	}
	return *usage.Input - cached, cached, *usage.Output, nil
}

func tokenSaleAmount(r TokenRates, sale *CurrencySale, usage TokenUsage) (int64, error) {
	if sale == nil {
		return tokenAmount(r, usage)
	}
	factor, err := sale.minorMultiplier()
	if err != nil {
		return 0, err
	}
	total, err := tokenCurrencyCost(sale.Rates, usage)
	if err != nil {
		return 0, err
	}
	return roundedMinorUnits(total.Mul(total, factor))
}

func tokenCurrencyCost(rates gateway.SupplierRates, usage TokenUsage) (*big.Rat, error) {
	inPrice, outPrice := rates.Amount(rates.Input), rates.Amount(rates.Output)
	cachedPrice := inPrice
	if rates.CachedInput != nil {
		cachedPrice = rates.Amount(*rates.CachedInput)
	}
	if inPrice == nil || cachedPrice == nil || outPrice == nil {
		return nil, ErrPricing
	}
	input, cached, output, err := tokenQuantities(usage, inPrice.Cmp(cachedPrice) != 0)
	if err != nil {
		return nil, err
	}
	var total, term big.Rat
	total.Mul(inPrice, big.NewRat(input, tokensPerRate))
	total.Add(&total, term.Mul(cachedPrice, big.NewRat(cached, tokensPerRate)))
	total.Add(&total, term.Mul(outPrice, big.NewRat(output, tokensPerRate)))
	return &total, nil
}

func settlementAmount(r TokenRates, sale *CurrencySale, formula string, usage TokenUsage) (int64, error) {
	if formula == APIMartBilledTokens {
		if usage.Output == nil || *usage.Output <= 0 {
			return 0, ErrPricing
		}
		var zero int64
		usage = TokenUsage{Input: &zero, Output: usage.Output}
	}
	return tokenSaleAmount(r, sale, usage)
}

func readTokenUsage(raw json.RawMessage) TokenUsage {
	var src map[string]json.RawMessage
	_ = json.Unmarshal(raw, &src)
	usage := map[string]int64{}
	for k, v := range src {
		if n := readCounter(v); n != nil {
			usage[k] = *n
		}
	}
	return TokenUsage{
		Total:       counter(usage, "total_tokens"),
		Meters:      metering.ReadMeters(src["_meters"]),
		Input:       counter(usage, "prompt_tokens", "input_tokens"),
		Output:      counter(usage, "completion_tokens", "output_tokens"),
		CachedInput: counter(usage, "cached_tokens"),
		CacheWrite:  counter(usage, "cache_write_tokens"),
	}
}

func counter(usage map[string]int64, keys ...string) *int64 {
	for _, key := range keys {
		if n, ok := usage[key]; ok {
			return &n
		}
	}
	return nil
}

// SanitizeUsage retains only recognized counters from a provider response.
// Absence stays distinct from a reported zero.
func SanitizeUsage(raw json.RawMessage) json.RawMessage {
	var source map[string]json.RawMessage
	_ = json.Unmarshal(raw, &source)
	out := map[string]any{}
	if meters := metering.ReadMeters(source["_meters"]); len(meters) > 0 {
		out["_meters"] = meters
	}
	keys := []string{
		"prompt_tokens",
		"completion_tokens",
		"total_tokens",
		"input_tokens",
		"output_tokens",
		"cached_tokens",
		"cache_write_tokens",
	}
	for _, key := range keys {
		if n := readCounter(source[key]); n != nil {
			out[key] = *n
		}
	}
	for _, key := range []string{"cached_tokens", "cache_write_tokens"} {
		if _, ok := out[key]; !ok {
			if n := detailCounter(source, key); n != nil {
				out[key] = *n
			}
		}
	}
	data, _ := json.Marshal(out)
	return data
}

func detailCounter(source map[string]json.RawMessage, name string) *int64 {
	for _, key := range []string{"prompt_tokens_details", "input_tokens_details"} {
		var details map[string]json.RawMessage
		if json.Unmarshal(source[key], &details) == nil {
			if n := readCounter(details[name]); n != nil {
				return n
			}
		}
	}
	if name != "cached_tokens" {
		return nil
	}
	for _, key := range []string{"prompt_cache_hit_tokens", "cache_tokens"} {
		if n := readCounter(source[key]); n != nil {
			return n
		}
	}
	return nil
}

func readCounter(raw json.RawMessage) *int64 {
	var n *int64
	if json.Unmarshal(raw, &n) != nil || n == nil || *n < 0 {
		return nil
	}
	return n
}

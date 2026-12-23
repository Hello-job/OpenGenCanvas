package credits

import (
	_ "embed"
	"encoding/json"
	"math/big"
	"strings"
	"sync"
	"unicode/utf8"

	"openmera.local/server/internal/gateway"
	"openmera.local/server/internal/metering"
)

const APIMartBilledUSD = "apimart_billed_usd"

// Source: APIMart /api/pricing/model, size_quality_tokens for both GPT Image 2.6 models.
// These counts estimate output before dispatch. The supplier receipt includes actual inputs and cache discounts.
//
//go:embed gpt_image_26_tokens.json
var gptImageTokenData []byte

var gptImageTokens = sync.OnceValue(func() map[string]map[string]int64 {
	var table map[string]map[string]int64
	if err := json.Unmarshal(gptImageTokenData, &table); err != nil {
		panic(err)
	}
	return table
})

func gptOutputTokens(model string, params map[string]any) (int64, error) {
	if model != "gpt-image-2.6-flare" && model != "gpt-image-2.6-sunburst" {
		return 0, ErrMetered
	}
	ratio, _ := params["ratio"].(string)
	res, _ := params["resolution"].(string)
	quality, _ := params["quality"].(string)
	if quality == "auto" {
		quality = "max"
	}
	if res != "1k" && res != "2k" && res != "4k" {
		return 0, ErrPricing
	}
	suffix := ""
	if res != "1k" {
		suffix = "@" + res
	}
	table := gptImageTokens()
	n := table[ratio+suffix][quality]
	// With an automatic aspect ratio the output dimensions aren't known before generation.
	if ratio == "auto" {
		for k, rates := range table {
			_, size, _ := strings.Cut(k, "@")
			if size == strings.TrimPrefix(suffix, "@") {
				n = max(n, rates[quality])
			}
		}
	}
	if n <= 0 {
		return 0, ErrPricing
	}
	return n, nil
}

func gptImageEstimate(
	model string, r *Rule, p map[string]any, prompt string, refs int,
) (int64, *SupplierAmount, error) {
	n, err := gptOutputTokens(model, p)
	if err != nil {
		return 0, nil, err
	}
	if r.Cost == nil || !r.Cost.Valid("token") || !gateway.PositiveCost(r.BillMinorPerUSD) {
		return 0, nil, ErrPricing
	}
	output := new(big.Rat).Mul(big.NewRat(n, tokensPerRate), r.Cost.Amount(r.Cost.Output))
	// One estimated text token per Unicode character. For reference images APIMart
	// budgets 1536 input tokens, priced at 8/5 of the same model's uncached text rate.
	input := big.NewRat(int64(utf8.RuneCountInString(prompt)), 1)
	input.Add(input, big.NewRat(int64(refs)*1536*8, 5))
	input.Quo(input, big.NewRat(tokensPerRate, 1)).Mul(input, r.Cost.Amount(r.Cost.Input))
	total := output.Add(output, input)
	usd, err := roundedCurrency(total)
	if err != nil {
		return 0, nil, err
	}
	amount, err := roundedMinorUnits(total.Mul(total, gateway.CostValue(r.BillMinorPerUSD)))
	return amount, &SupplierAmount{Currency: "USD", Amount: usd}, err
}

func executionSale(frozen PriceSnapshot, c *ExecutionCharge) (int64, error) {
	if frozen.Expression != nil {
		return expressionAmount(frozen.Expression.Final(readTokenUsage(c.Usage).facts()))
	}
	if frozen.Settlement == GatewaySettlement {
		return gatewaySale(frozen, c)
	}
	if frozen.Settlement != APIMartBilledUSD {
		u := pixelFrameUsage(frozen, readTokenUsage(c.Usage))
		return settlementAmount(*frozen.Tokens, frozen.TokenSale, frozen.Settlement, u)
	}
	var bill metering.Receipt
	if c.SupplierBillJSON == nil || json.Unmarshal([]byte(*c.SupplierBillJSON), &bill) != nil ||
		bill.Currency != "USD" || !gateway.PositiveCost(frozen.BillMinorPerUSD) {
		return 0, ErrPricing
	}
	usd := gateway.CostValue(bill.Amount)
	if usd == nil {
		return 0, ErrPricing
	}
	return roundedMinorUnits(usd.Mul(usd, gateway.CostValue(frozen.BillMinorPerUSD)))
}

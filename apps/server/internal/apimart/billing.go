package apimart

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"time"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

var ErrAccountPricing = errors.New("supplier_price_unavailable")

var chargeID = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$`)
var decimalCost = regexp.MustCompile(`^(0|[1-9][0-9]{0,12})(\.[0-9]{1,16})?([eE][+-]?[0-9]{1,2})?$`)
var rateName = regexp.MustCompile(`^[a-z][a-z0-9_]{0,47}$`)

type AccountQuote struct {
	Unit            string            `json:"unit"`
	Source          string            `json:"source"`
	SpecSource      string            `json:"specSource"`
	Estimated       bool              `json:"estimated"`
	EstimateSeconds int               `json:"estimateSeconds,omitempty"`
	UnitUSD         string            `json:"unitUsd,omitempty"`
	TotalUSD        string            `json:"totalUsd,omitempty"`
	TokenUSD        map[string]string `json:"tokenUsd,omitempty"`
}

// QuoteAccount only reads the current connection's account price. It never calls a model.
func (c *Client) QuoteAccount(
	ctx context.Context, conn models.RuntimeConnection, spec url.Values,
) (AccountQuote, error) {
	var quote AccountQuote
	if !models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
		return quote, ErrAccountPricing
	}
	var wire struct {
		Currency   string                 `json:"currency"`
		Unit       string                 `json:"unit"`
		Source     string                 `json:"price_source"`
		SpecSource string                 `json:"spec_source"`
		Estimated  bool                   `json:"estimated"`
		UnitUSD    json.Number            `json:"unit_price_usd"`
		TotalUSD   json.Number            `json:"total_usd"`
		TokenUSD   map[string]json.Number `json:"unit_prices"`
	}
	if err := c.request(ctx, conn, "GET", "/pricing/model?"+spec.Encode(), nil, &wire); err != nil {
		var provider *Error
		if errors.As(err, &provider) && provider.Status == 404 {
			return quote, ErrAccountPricing
		}
		return quote, err
	}
	if wire.Currency != "USD" || !rateName.MatchString(wire.Unit) {
		return quote, ErrAccountPricing
	}
	quote = AccountQuote{
		Unit: wire.Unit, Estimated: wire.Estimated, UnitUSD: money(wire.UnitUSD), TotalUSD: money(wire.TotalUSD),
		TokenUSD: map[string]string{},
	}
	switch wire.Source {
	case "user_override", "membership", "group", "default":
		quote.Source = wire.Source
	}
	if wire.SpecSource == "default" || wire.SpecSource == "request" {
		quote.SpecSource = wire.SpecSource
	}
	for key, number := range wire.TokenUSD {
		if value := money(number); rateName.MatchString(key) && value != "" {
			quote.TokenUSD[key] = value
		}
	}
	// This SKU's account endpoint returns the ten-second estimate across durations.
	if spec.Get("model") == "gemini-omni-flash-preview" && quote.TotalUSD != "" {
		quote.Estimated, quote.EstimateSeconds = true, 10
	}
	if quote.TotalUSD == "" && quote.UnitUSD == "" && len(quote.TokenUSD) == 0 {
		return AccountQuote{}, ErrAccountPricing
	}
	return quote, nil
}

func money(number json.Number) string {
	if value := number.String(); decimalCost.MatchString(value) {
		return value
	}
	return ""
}

func chargeBill(source string, usd, providerCredits json.Number) *metering.Receipt {
	amount := money(usd)
	if amount == "" {
		return nil
	}
	return &metering.Receipt{Source: source, Currency: "USD", Amount: amount, Credits: money(providerCredits)}
}

func ValidChargeID(id string) bool { return chargeID.MatchString(id) }

// ReadBill looks up an ID observed in a provider response. It only retries a
// missing log, which can be published shortly after the generation finishes.
func (c *Client) ReadBill(ctx context.Context, conn models.RuntimeConnection,
	id string) (*metering.Receipt, json.RawMessage) {
	if !models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) || !ValidChargeID(id) {
		return nil, nil
	}
	call, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	bill, usage, missing := c.readBill(call, conn, id)
	if !missing {
		return bill, usage
	}
	delay := time.NewTimer(500 * time.Millisecond)
	defer delay.Stop()
	select {
	case <-call.Done():
		return nil, nil
	case <-delay.C:
		bill, usage, _ = c.readBill(call, conn, id)
		return bill, usage
	}
}

func (c *Client) readBill(
	ctx context.Context, conn models.RuntimeConnection, id string,
) (*metering.Receipt, json.RawMessage, bool) {
	var result struct {
		ID   string            `json:"request_id"`
		Data []json.RawMessage `json:"data"`
	}
	ctx = outbound.WithRequestKind(ctx, "receipt")
	if err := c.request(ctx, conn, "GET", "/logs/requests/"+id, nil, &result); err != nil {
		var provider *Error
		return nil, nil, errors.As(err, &provider) && provider.Status == 404
	}
	if result.ID != id {
		return nil, nil, false
	}
	var matched *metering.Receipt
	var usage json.RawMessage
	for _, raw := range result.Data {
		var record struct {
			ID      string      `json:"id"`
			TaskID  string      `json:"task_id"`
			Type    string      `json:"type"`
			USD     json.Number `json:"cost_usd"`
			Credits json.Number `json:"cost_credits"`
			Input   *int64      `json:"prompt_tokens"`
			Output  *int64      `json:"completion_tokens"`
		}
		if json.Unmarshal(raw, &record) != nil {
			return nil, nil, false
		}
		if record.Type != "consume" || record.ID != id && record.TaskID != id {
			continue
		}
		if matched != nil {
			return nil, nil, false
		}
		matched = chargeBill("apimart_request_log", record.USD, record.Credits)
		if matched == nil {
			return nil, nil, false
		}
		matched.RequestID = id
		// Fixed-price media may report 0/0 without a Token meter.
		if record.Output != nil && (*record.Output != 0 || record.Input != nil && *record.Input != 0) {
			usage = raw
		}
	}
	return matched, usage, false
}

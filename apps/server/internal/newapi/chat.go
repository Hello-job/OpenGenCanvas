package newapi

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"

	"time"

	"opengencanvas.local/server/internal/metering"
)

func (c *Client) ChatBaseURL() string { return c.base }

// Chat sends only a server-built request to the exact configured relay endpoint.
// The caller owns the streaming deadline and the response body.
func (c *Client) Chat(req *http.Request) (*http.Response, error) {
	if req.Method != http.MethodPost || req.URL.String() != c.ChatBaseURL()+"/chat/completions" {
		return nil, errors.New("New API chat target changed")
	}
	req.Header = make(http.Header)
	c.authenticate(req)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	req.GetBody = nil
	client := *c.http
	client.Timeout = 0
	return client.Do(req)
}

func (c *Client) QuotaUnit(ctx context.Context) (int64, error) {
	raw, err := c.call(ctx, http.MethodGet, "/api/status", nil)
	var status struct {
		Success bool
		Data    struct {
			Unit int64 `json:"quota_per_unit"`
		}
	}
	if err != nil || json.Unmarshal(raw, &status) != nil || !status.Success || status.Data.Unit <= 0 {
		return 0, errors.New("New API quota unit unavailable")
	}
	return status.Data.Unit, nil
}

var requestIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

func ValidRequestID(id string) bool { return requestIDPattern.MatchString(id) }

type Consumption struct {
	RequestID string `json:"request_id"`
	Model     string `json:"model_name"`
	Type      int    `json:"type"`
	Quota     *int64 `json:"quota"`
}

func (r Consumption) Receipt() *metering.Receipt {
	if r.Quota == nil || *r.Quota < 0 || !ValidRequestID(r.RequestID) {
		return nil
	}
	quota := strconv.FormatInt(*r.Quota, 10)
	return &metering.Receipt{Source: metering.QuotaSource, RequestID: r.RequestID,
		Currency: "QUOTA", Amount: quota, Credits: quota}
}

func (c *Client) RecentConsumption(ctx context.Context) ([]Consumption, error) {
	raw, err := c.call(ctx, http.MethodGet, "/api/log/token", nil)
	var logs struct {
		Success bool
		Data    []Consumption
	}
	if err != nil || json.Unmarshal(raw, &logs) != nil || !logs.Success {
		return nil, errors.New("New API usage unavailable")
	}
	return logs.Data, nil
}

// Receipt reads one credential-scoped log window without retrying or issuing a generation request.
func (c *Client) Receipt(ctx context.Context, id, model string) (*Consumption, error) {
	if !ValidRequestID(id) {
		return nil, errors.New("invalid gateway request ID")
	}
	logs, err := c.RecentConsumption(ctx)
	if err != nil {
		return nil, err
	}
	return matchConsumption(logs, id, model)
}

// ReceiptWindow groups read-only lookups for one refresh pass by frozen endpoint,
// token and headers. A missing or expired receipt must not multiply upstream calls.
type ReceiptWindow map[[32]byte]receiptBatch

type receiptBatch struct {
	logs []Consumption
	err  error
}

func (w ReceiptWindow) Lookup(ctx context.Context, c *Client, id, model string) (*Consumption, error) {
	if !ValidRequestID(id) {
		return nil, errors.New("invalid gateway request ID")
	}
	raw, err := json.Marshal([]any{c.origin, c.token, c.headers})
	if err != nil {
		return nil, err
	}
	key := sha256.Sum256(raw)
	batch, ok := w[key]
	if !ok {
		batch.logs, batch.err = c.RecentConsumption(ctx)
		w[key] = batch
	}
	if batch.err != nil {
		return nil, batch.err
	}
	return matchConsumption(batch.logs, id, model)
}

func matchConsumption(logs []Consumption, id, model string) (*Consumption, error) {
	var match *Consumption
	for i := range logs {
		row := &logs[i]
		if row.Type != 2 || row.RequestID != id {
			continue
		}
		if row.Model != model || row.Quota == nil || *row.Quota < 0 || match != nil {
			return nil, errors.New("ambiguous New API consumption")
		}
		match = row
	}
	return match, nil
}

func (c *Client) Consumption(ctx context.Context, id, model string) (*Consumption, error) {
	if !ValidRequestID(id) {
		return nil, errors.New("invalid gateway request ID")
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	for attempt := 0; attempt < 3; attempt++ {
		match, err := c.Receipt(ctx, id, model)
		if err != nil {
			return nil, err
		}
		if match != nil {
			return match, nil
		}
		if attempt < 2 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(300 * time.Millisecond):
			}
		}
	}
	return nil, errors.New("New API consumption not recorded")
}

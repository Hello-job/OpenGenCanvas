package apimart

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/outbound"
)

type Error struct {
	Code             string
	Uncertain        bool
	Status           int
	RetryAfter       string
	ReceiptRequestID string
}

func (e *Error) Error() string { return e.Code }

type Client struct {
	HTTP       *http.Client
	Deployment *newapi.Client
}

func New() *Client { return &Client{HTTP: outbound.NewClient()} }
func NewWithDNS(raw string) (*Client, error) {
	client, e := outbound.NewClientWithDNS(raw)
	if e != nil {
		return nil, e
	}
	return &Client{HTTP: client}, nil
}
func addressError(err error) *Error {
	for _, cause := range []error{outbound.ErrBlocked, outbound.ErrDNS, outbound.ErrFakeIP} {
		if errors.Is(err, cause) {
			return &Error{Code: cause.Error()}
		}
	}
	return nil
}
func code(status int) string {
	switch status {
	case 400, 422:
		return "upstream_invalid_input"
	case 401, 403:
		return "upstream_unauthorized"
	case 402:
		return "upstream_insufficient_balance"
	case 429:
		return "upstream_rate_limited"
	default:
		return "upstream_unavailable"
	}
}
func (c *Client) request(ctx context.Context, conn models.RuntimeConnection, method, path string, body any, result any) error {
	var data []byte
	if body != nil {
		var e error
		data, e = json.Marshal(body)
		if e != nil {
			return &Error{Code: "upstream_invalid_input"}
		}
	}
	return c.requestData(ctx, conn, method, path, bytes.NewReader(data), "application/json", result)
}
func (c *Client) requestData(ctx context.Context, conn models.RuntimeConnection, method, path string, body io.Reader, contentType string, result any) error {
	req, e := http.NewRequestWithContext(ctx, method, strings.TrimRight(conn.BaseURL, "/")+path, body)
	if e != nil {
		return &Error{Code: "outbound_address_blocked"}
	}
	send := c.HTTP.Do
	if c.Deployment.IsPrivateTarget(conn.BaseURL) {
		send = c.Deployment.DoLocal
	} else if _, e = outbound.ValidateURL(req.URL.String()); e != nil {
		return &Error{Code: "outbound_address_blocked"}
	}
	for k, v := range conn.Headers {
		req.Header.Set(k, v)
	}
	bindProviderAuth(req, conn)
	req.Header.Set("Accept", providerResponseAccept(result))
	if body != nil {
		req.Header.Set("Content-Type", contentType)
	}
	req.GetBody = nil
	kind := "submit"
	if method == http.MethodGet {
		kind = "poll"
	}
	res, e := outbound.DoRecorded(req, kind, send)
	if e != nil {
		if blocked := addressError(e); blocked != nil {
			return blocked
		}
		return &Error{Code: "upstream_unavailable", Uncertain: billableMethod(method)}
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		out := &Error{
			Code: code(res.StatusCode), Status: res.StatusCode, RetryAfter: res.Header.Get("Retry-After"),
			Uncertain: billableMethod(method) && ambiguousStatus(res.StatusCode),
		}
		if billableMethod(method) {
			id := res.Header.Get("X-Oneapi-Request-Id")
			if conn.NewAPIReceipts && newapi.ValidRequestID(id) ||
				!conn.NewAPIReceipts && models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) && ValidChargeID(id) {
				out.ReceiptRequestID = id
			}
		}
		return out
	}
	return readProviderResponse(res, method, result)
}

func bindProviderAuth(req *http.Request, conn models.RuntimeConnection) {
	switch conn.Provider {
	case "gemini":
		req.Header.Del("Authorization")
		req.Header.Set("X-Goog-Api-Key", conn.APIKey)
	case "vidu":
		req.Header.Set("Authorization", "Token "+conn.APIKey)
	default:
		req.Header.Set("Authorization", "Bearer "+conn.APIKey)
	}
}

func billableMethod(method string) bool {
	return method == http.MethodPost || method == http.MethodPut
}

func readProviderResponse(res *http.Response, method string, result any) error {
	if reader, ok := result.(interface{ read(*http.Response) error }); ok {
		return reader.read(res)
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, 2*1024*1024+1))
	if err != nil || len(raw) > 2*1024*1024 || result != nil && json.Unmarshal(raw, result) != nil {
		return &Error{Code: "upstream_invalid_response", Uncertain: billableMethod(method)}
	}
	return nil
}

// Test checks credentials using a read-only endpoint supported by the selected protocol.
func (c *Client) Test(ctx context.Context, conn models.RuntimeConnection) error {
	if conn.Provider == "volcengine" || conn.Provider == "gemini" {
		return c.testNativeVideo(ctx, conn)
	}
	if conn.Provider == "vidu" {
		return c.testVidu(ctx, conn)
	}
	if conn.Provider == "metaso" {
		return c.testMetaso(ctx, conn)
	}
	if conn.Provider == "minimax" {
		_, err := c.MiniMaxVoices(ctx, conn)
		return err
	}
	if conn.Provider == "openai-compatible" ||
		(conn.Provider == "apimart" && !models.UsesAPIMartBilling(conn.Provider, conn.BaseURL)) {
		_, err := c.Directory(ctx, conn)
		return err
	}
	var result struct {
		Success *bool `json:"success"`
	}
	if e := c.request(ctx, conn, "GET", "/balance", nil, &result); e != nil {
		return e
	}
	if result.Success == nil {
		return &Error{Code: "upstream_invalid_response"}
	}
	if !*result.Success {
		return &Error{Code: "upstream_unauthorized"}
	}
	return nil
}

type ImageInput struct {
	Model      string   `json:"model"`
	Prompt     string   `json:"prompt"`
	Size       string   `json:"size"`
	Resolution string   `json:"resolution"`
	N          int      `json:"n"`
	Images     []string `json:"image_urls,omitempty"`
}

var taskID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,200}$`)

func (c *Client) Submit(ctx context.Context, conn models.RuntimeConnection, input ImageInput) (string, error) {
	return c.submit(ctx, conn, "/images/generations", input)
}
func ambiguousStatus(status int) bool {
	return status < 400 || status >= 500 || status == http.StatusRequestTimeout || status == http.StatusConflict
}

func (c *Client) submit(ctx context.Context, conn models.RuntimeConnection, path string, input any) (string, error) {
	var result struct {
		Code int `json:"code"`
		Data []struct {
			ID string `json:"task_id"`
		} `json:"data"`
		Error *struct {
			Code int `json:"code"`
		} `json:"error"`
	}
	if e := c.request(ctx, conn, "POST", path, input, &result); e != nil {
		return "", e
	}
	if result.Error != nil {
		unknown := len(result.Data) > 0 || ambiguousStatus(result.Error.Code)
		return "", &Error{Code: code(result.Error.Code), Status: result.Error.Code, Uncertain: unknown}
	}
	if result.Code != 200 || len(result.Data) != 1 || !taskID.MatchString(result.Data[0].ID) {
		return "", &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	return result.Data[0].ID, nil
}

type Task struct {
	GatewayRequestID string `json:"-"`
	BinaryAudio      []byte `json:"-"`
	DurationSeconds  int
	ProviderCredits  int
	Outputs          []ImageOutput
	Status           string
	Progress         int
	ProviderStage    string
	QueueAhead       int
	ImageURL         string
	ErrorCode        string
	InputBilled      bool
	Bill             *metering.Receipt
	Usage            json.RawMessage
}

type resultKind uint8

const (
	imageResult resultKind = iota
	videoResult
	orderedLayerResult
)

func (c *Client) Poll(ctx context.Context, conn models.RuntimeConnection, id string) (Task, error) {
	return c.poll(ctx, conn, id, imageResult)
}

func (c *Client) PollOrderedLayers(ctx context.Context, conn models.RuntimeConnection, id string) (Task, error) {
	return c.poll(ctx, conn, id, orderedLayerResult)
}

func (c *Client) poll(ctx context.Context, conn models.RuntimeConnection, id string, kind resultKind) (Task, error) {
	if !taskID.MatchString(id) {
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
	var result struct {
		Code int `json:"code"`
		Data struct {
			ID       string          `json:"id"`
			Status   string          `json:"status"`
			Progress float64         `json:"progress"`
			Error    json.RawMessage `json:"error"`
			Cost     json.Number     `json:"cost"`
			Credits  json.Number     `json:"credits_cost"`
			Usage    json.RawMessage `json:"usage"`
			Result   struct {
				Images []wireImage `json:"images"`
				Videos []wireImage `json:"videos"`
			} `json:"result"`
		} `json:"data"`
	}
	if e := c.request(ctx, conn, "GET", "/tasks/"+id, nil, &result); e != nil {
		return Task{}, e
	}
	if result.Code != 200 || (result.Data.ID != "" && result.Data.ID != id) {
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
	task := Task{Status: result.Data.Status, Progress: max(0, min(99, int(result.Data.Progress)))}
	switch task.Status {
	case "pending", "submitted", "queued", "processing":
		return task, nil
	case "failed", "cancelled":
		task.ErrorCode = taskFailureCode(result.Data.Error)
		task.InputBilled = taskInputBilled(result.Data.Error)
		task.Usage = result.Data.Usage
		if models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
			task.Bill = chargeBill("apimart_task_status", result.Data.Cost, result.Data.Credits)
		}
		return task, nil
	case "completed":
		if models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
			task.Bill = chargeBill("apimart_task_status", result.Data.Cost, result.Data.Credits)
		}
		task.Usage = result.Data.Usage
		if kind == videoResult {
			result.Data.Result.Images = result.Data.Result.Videos
		}
		parse := imageOutputs
		if kind == orderedLayerResult {
			parse = orderedLayerOutputs
		}
		outputs, err := parse(result.Data.Result.Images)
		if err != nil {
			return task, err
		}
		task.Outputs = outputs
		task.ImageURL = outputs[0].URL
		return task, nil
	default:
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
}

// Classify reviewed provider errors without persisting arbitrary upstream text.
func taskFailureCode(raw json.RawMessage) string {
	var failure struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if json.Unmarshal(raw, &failure) == nil {
		switch failure.Code {
		case "content_policy_violation", "content_safety_violation", "safety_check_failed":
			return "upstream_content_rejected"
		case "task_failed":
			if strings.HasPrefix(strings.ToLower(strings.TrimSpace(failure.Message)),
				"your request did not pass content safety review.") {
				return "upstream_content_rejected"
			}
		}
	}
	return "upstream_generation_failed"
}

func taskInputBilled(raw json.RawMessage) bool {
	var failure struct {
		Message string `json:"message"`
	}
	// A provider debit warning must block an automatic release even without a classification code.
	if json.Unmarshal(raw, &failure) != nil && json.Unmarshal(raw, &failure.Message) != nil {
		return false
	}
	return strings.Contains(strings.ToLower(failure.Message),
		"this task is billed for input only, with no output cost")
}
func (c *Client) Download(ctx context.Context, raw string) ([]byte, error) {
	return c.download(ctx, raw, 30*1024*1024)
}
func (c *Client) download(ctx context.Context, raw string, limit int64) ([]byte, error) {
	if _, e := outbound.ValidateURL(raw); e != nil {
		return nil, &Error{Code: "outbound_address_blocked"}
	}
	req, e := http.NewRequestWithContext(ctx, "GET", raw, nil)
	if e != nil {
		return nil, &Error{Code: "outbound_address_blocked"}
	}
	// Never copy provider headers or Authorization onto an output/CDN request.
	res, e := outbound.DoRecorded(req, "download", c.HTTP.Do)
	if e != nil {
		if blocked := addressError(e); blocked != nil {
			return nil, blocked
		}
		return nil, &Error{Code: "image_download_failed"}
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, &Error{Code: "image_download_failed"}
	}
	data, e := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if e != nil || int64(len(data)) > limit {
		return nil, &Error{Code: "image_download_failed"}
	}
	return data, nil
}

package newapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"opengencanvas.local/server/internal/outbound"
	"regexp"
	"strings"
	"time"
)

type Model struct {
	ID        string   `json:"id"`
	Endpoints []string `json:"supported_endpoint_types"`
}

type Client struct {
	origin  string
	base    string
	token   string
	http    *http.Client
	headers map[string]string
}

// The origin is operator configuration. Only the local Compose service and
// loopback may carry a relay token over plain HTTP.
func New(origin, token string) (*Client, error) {
	if origin != "" && token == "" {
		return nil, errors.New("missing New API token")
	}
	return newClient(origin, token)
}

// Deployment optionally pins one local network origin. Ordinary channels carry their own tokens.
func Deployment(origin string) (*Client, error) {
	return newClient(origin, "")
}

func newClient(origin, token string) (*Client, error) {
	if token == "" && origin == "" {
		return nil, nil
	}
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery ||
		u.Fragment != "" || (u.Path != "" && u.Path != "/") ||
		strings.ContainsAny(token, " \t\r\n") {
		return nil, errors.New("invalid New API service configuration")
	}
	local := u.Hostname() == "new-api" || u.Hostname() == "localhost" || net.ParseIP(u.Hostname()).IsLoopback()
	if u.Scheme != "https" && !(local && u.Scheme == "http") {
		return nil, errors.New("New API service requires HTTPS")
	}
	if !local {
		if _, err := outbound.ValidateURL(origin); err != nil {
			return nil, err
		}
		origin = strings.TrimRight(origin, "/")
		return &Client{origin: origin, base: origin + "/v1", token: token, http: outbound.NewClient()}, nil
	}
	client := &http.Client{
		Transport:     &http.Transport{Proxy: nil, IdleConnTimeout: 60 * time.Second},
		Timeout:       15 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	origin = u.Scheme + "://" + u.Host
	return &Client{origin: origin, base: origin + "/v1", token: token, http: client}, nil
}

// Only a deployment-specified local origin may use an internal transport.
func (c *Client) IsPrivateTarget(base string) bool {
	if c == nil || base != c.ChatBaseURL() {
		return false
	}
	u, err := url.Parse(c.origin)
	return err == nil && (u.Hostname() == "new-api" || u.Hostname() == "localhost" ||
		net.ParseIP(u.Hostname()).IsLoopback())
}

// DoLocal sends a protocol request prepared with the saved channel credentials.
// Only the configured origin and its API prefix are eligible. Redirects stay disabled.
func (c *Client) DoLocal(req *http.Request) (*http.Response, error) {
	if !c.IsPrivateTarget(c.ChatBaseURL()) || !strings.HasPrefix(req.URL.String(), c.ChatBaseURL()+"/") {
		return nil, errors.New("invalid local channel target")
	}
	client := *c.http
	client.Timeout = 0
	return client.Do(req)
}

// Bound uses the frozen channel credentials. Only the exact operator-configured
// endpoint can reuse its private network transport. Every other target uses public egress.
func (c *Client) Bound(base, key string, headers map[string]string) (*Client, error) {
	return c.BoundWithTransport(base, key, headers, nil)
}

// BoundWithTransport shares the server's public HTTPS client (including its
// configured DNS resolver). A pinned local gateway keeps its own transport.
func (c *Client) BoundWithTransport(base, key string, headers map[string]string, public *http.Client) (*Client, error) {
	if c != nil && base == c.ChatBaseURL() {
		next := *c
		if key == "" {
			return nil, errors.New("missing channel credential")
		}
		next.token = key
		next.headers = headers
		return &next, nil
	}
	if _, err := outbound.ValidateURL(base); err != nil || key == "" {
		return nil, errors.New("invalid channel endpoint")
	}
	if public == nil {
		public = outbound.NewClient()
	}
	return &Client{origin: strings.TrimSuffix(base, "/v1"), base: base, token: key,
		headers: headers, http: public}, nil
}

func (c *Client) authenticate(req *http.Request) {
	for k, v := range c.headers {
		req.Header.Set(k, v)
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
}

func (c *Client) call(ctx context.Context, method, path string, body []byte) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, c.origin+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	c.authenticate(req)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := outbound.DoRecorded(req, "receipt", c.http.Do)
	if err != nil {
		return nil, errors.New("New API unavailable")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("New API returned HTTP %d", res.StatusCode)
	}
	const maxBytes = 4 << 20
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxBytes+1))
	if err != nil || len(raw) > maxBytes {
		return nil, errors.New("invalid New API response")
	}
	return raw, nil
}

func (c *Client) Models(ctx context.Context) ([]Model, error) {
	raw, err := c.call(ctx, http.MethodGet, "/v1/models", nil)
	if err != nil {
		return nil, err
	}
	var list struct {
		Object string  `json:"object"`
		Data   []Model `json:"data"`
	}
	if json.Unmarshal(raw, &list) != nil || list.Object != "list" || list.Data == nil {
		return nil, errors.New("invalid New API model directory")
	}
	for i, m := range list.Data {
		if strings.TrimSpace(m.ID) == "" {
			return nil, errors.New("invalid New API model ID")
		}
		if m.Endpoints == nil {
			list.Data[i].Endpoints = []string{}
		}
	}
	return list.Data, nil
}

var pluginKey = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
var ErrTaskInput = errors.New("invalid New API quote input")

type TaskEstimate struct {
	Quota        int64 `json:"estimatedQuota"`
	QuotaPerUnit int64 `json:"quotaPerUnit"`
}

func (c *Client) EstimateTask(ctx context.Context, plugin string, body json.RawMessage) (TaskEstimate, error) {
	var in struct {
		Model string `json:"model"`
	}
	if !pluginKey.MatchString(plugin) || len(body) > 65536 ||
		json.Unmarshal(body, &in) != nil || strings.TrimSpace(in.Model) == "" {
		return TaskEstimate{}, ErrTaskInput
	}
	raw, err := c.call(ctx, http.MethodPost, "/v1/tasks/"+plugin+"/quote", body)
	if err != nil {
		return TaskEstimate{}, err
	}
	var wire struct {
		Quota *int64 `json:"estimated_quota"`
		Unit  int64  `json:"quota_per_unit"`
	}
	if json.Unmarshal(raw, &wire) != nil || wire.Quota == nil || *wire.Quota < 0 || wire.Unit <= 0 {
		return TaskEstimate{}, errors.New("invalid New API estimate")
	}
	return TaskEstimate{Quota: *wire.Quota, QuotaPerUnit: wire.Unit}, nil
}

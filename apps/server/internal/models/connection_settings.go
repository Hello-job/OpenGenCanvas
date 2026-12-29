package models

import (
	"context"
	"encoding/json"
	"net"
	"net/url"
	"regexp"
	"sort"
	"strings"
)

type HeaderInput struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}
type HeaderStatus struct {
	Name       string `json:"name"`
	Configured bool   `json:"configured"`
}

var headerName = regexp.MustCompile("^[A-Za-z][A-Za-z0-9-]{0,63}$")

func endpoint(provider, raw string) (string, error) {
	var defaultURL string
	switch provider {
	case "minimax":
		defaultURL = "https://api.minimax.io/v1"
	case "vidu":
		defaultURL = "https://api.vidu.cn"
	case "metaso":
		defaultURL = "https://metaso.cn/api/minimax/v2"
	case "volcengine":
		defaultURL = "https://ark.cn-beijing.volces.com/api/v3"
	case "apimart", "openai-compatible", "gemini":
	default:
		return "", ErrInvalid
	}
	raw = strings.TrimRight(strings.TrimSpace(raw), "/")
	if raw == "" {
		raw = defaultURL
	}
	u, e := url.Parse(raw)
	if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Opaque != "" || len(raw) > 500 || strings.ContainsAny(raw, "\r\n\\") {
		return "", ErrInvalid
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if host == "localhost" || !strings.Contains(host, ".") || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		return "", ErrInvalid
	}
	if ip := net.ParseIP(host); ip != nil && (!ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast()) {
		return "", ErrInvalid
	}
	if u.Port() != "" && u.Port() != "443" {
		return "", ErrInvalid
	}
	if provider == "openai-compatible" && strings.HasSuffix(strings.TrimRight(u.Path, "/"), "/chat/completions") {
		return "", ErrInvalid
	}
	if provider == "gemini" && !strings.HasSuffix(u.Path, "/v1beta") {
		raw += "/v1beta"
		if len(raw) > 500 {
			return "", ErrInvalid
		}
	}
	// DNS/IP/redirect validation is also required at actual network dispatch.
	return raw, nil
}

// Credentials from a saved channel may only be retained for the same endpoint.
func (s *Directory) connectionEndpoint(in ConnectionInput) (string, error) {
	if !ValidName(in.Name) || in.Enabled == nil || len(in.APIKey) > 4096 || strings.ContainsAny(in.APIKey, "\r\n\x00") {
		return "", ErrInvalid
	}
	if in.Provider == "openai-compatible" && s.Deployment.IsPrivateTarget(in.BaseURL) {
		return in.BaseURL, nil
	}
	return endpoint(in.Provider, in.BaseURL)
}

func validConnectionEdit(row Connection, target string, in ConnectionInput) bool {
	if row.Provider != in.Provider {
		return false
	}
	if target == row.BaseURL {
		return true
	}
	if in.APIKey == "" {
		return false
	}
	if in.Headers == nil {
		return len(row.EncryptedHeaders) == 0
	}
	for _, header := range *in.Headers {
		if strings.TrimSpace(header.Value) == "" {
			return false
		}
	}
	return true
}
func reservedHeader(name string) bool {
	switch name {
	case "authorization", "proxy-authorization", "host", "content-type", "content-length", "connection",
		"transfer-encoding", "upgrade", "cookie", "set-cookie", "trailer", "te",
		"x-opengencanvas-request", "forwarded":
		return true
	}
	return strings.HasPrefix(name, "x-forwarded-")
}
func (s *Directory) readHeaders(row Connection) (map[string]string, error) {
	result := map[string]string{}
	if len(row.EncryptedHeaders) == 0 {
		return result, nil
	}
	if s.cipher == nil {
		return nil, ErrKey
	}
	raw, e := open(s.cipher, row.ID+":headers", row.EncryptedHeaders)
	if e != nil {
		return nil, e
	}
	if json.Unmarshal(raw, &result) != nil {
		return nil, ErrKey
	}
	return result, nil
}
func (s *Directory) headerStatus(row *Connection) error {
	headers, e := s.readHeaders(*row)
	if e != nil {
		return e
	}
	row.Headers = []HeaderStatus{}
	for name := range headers {
		row.Headers = append(row.Headers, HeaderStatus{Name: name, Configured: true})
	}
	sort.Slice(row.Headers, func(i, j int) bool { return row.Headers[i].Name < row.Headers[j].Name })
	return nil
}
func (s *Directory) applyConnectionSettings(row *Connection, in ConnectionInput) error {
	if in.RequestTimeoutSeconds != nil {
		row.RequestTimeoutSeconds = *in.RequestTimeoutSeconds
	}
	if in.ConcurrencyLimit != nil {
		row.ConcurrencyLimit = *in.ConcurrencyLimit
	}
	if row.RequestTimeoutSeconds < 10 || row.RequestTimeoutSeconds > 600 || row.ConcurrencyLimit < 1 || row.ConcurrencyLimit > 32 {
		return ErrInvalid
	}
	if in.Headers == nil {
		return nil
	}
	if len(*in.Headers) > 16 {
		return ErrInvalid
	}
	old, e := s.readHeaders(*row)
	if e != nil {
		return e
	}
	next := map[string]string{}
	for _, header := range *in.Headers {
		name := strings.ToLower(strings.TrimSpace(header.Name))
		value := strings.TrimSpace(header.Value)
		reserved := reservedHeader(name) || row.Provider == "gemini" && name == "x-goog-api-key"
		if !headerName.MatchString(name) || reserved || len(value) > 1024 || strings.ContainsAny(value, "\r\n\x00") {
			return ErrInvalid
		}
		if _, exists := next[name]; exists {
			return ErrInvalid
		}
		if value == "" {
			value = old[name]
		}
		if value == "" {
			return ErrInvalid
		}
		next[name] = value
	}
	raw, _ := json.Marshal(next)
	row.EncryptedHeaders = seal(s.cipher, row.ID+":headers", string(raw))
	return nil
}

// RuntimeConnection is the server-only handoff for the next generation module.
// It does not authenticate upstream or perform network requests.
type RuntimeConnection struct {
	NewAPIReceipts                          bool
	Provider, BaseURL                       string
	APIKey                                  string            `json:"-"`
	Headers                                 map[string]string `json:"-"`
	RequestTimeoutSeconds, ConcurrencyLimit int
}

func (s *Directory) RuntimeConnection(ctx context.Context, id string) (RuntimeConnection, error) {
	if !ValidID(id) {
		return RuntimeConnection{}, ErrNotFound
	}
	if s.cipher == nil {
		return RuntimeConnection{}, ErrKey
	}
	var row Connection
	if e := s.DB.WithContext(ctx).First(&row, "id = ? AND enabled", id).Error; e != nil {
		return RuntimeConnection{}, LookupError(e)
	}
	return s.runtime(row)
}

func (s *Directory) runtime(row Connection) (RuntimeConnection, error) {
	if s.cipher == nil {
		return RuntimeConnection{}, ErrKey
	}
	key, e := open(s.cipher, row.ID, row.EncryptedKey)
	if e != nil {
		return RuntimeConnection{}, e
	}
	headers, e := s.readHeaders(row)
	if e != nil {
		return RuntimeConnection{}, e
	}
	return RuntimeConnection{NewAPIReceipts: row.NewAPIReceipts,
		Provider: row.Provider, BaseURL: row.BaseURL, APIKey: string(key), Headers: headers,
		RequestTimeoutSeconds: row.RequestTimeoutSeconds, ConcurrencyLimit: row.ConcurrencyLimit,
	}, nil
}

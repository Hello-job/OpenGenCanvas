// Package connectors authorizes remote clients to delegate work to the existing Agent.
package connectors

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/url"
	"slices"
	"strings"
	"time"

	"opengencanvas.local/server/internal/database"
)

const ReadScope = "agent:read"
const RunScope = "agent:run"
const AccessTTL = time.Hour
const GrantTTL = 30 * 24 * time.Hour

var ErrInvalid = errors.New("invalid_connector_request")
var ErrGrant = errors.New("invalid_grant")
var ErrNotFound = errors.New("connector_not_found")
var ErrReadOnly = errors.New("connector_read_only")
var ErrReauthorize = errors.New("connector_reauthorization_required")

type Client struct {
	ID           string    `json:"client_id" gorm:"primaryKey"`
	Name         string    `json:"client_name"`
	RedirectURIs []string  `json:"redirect_uris" gorm:"serializer:json;type:jsonb"`
	CreatedAt    time.Time `json:"-"`
}

func (Client) TableName() string { return "agent_oauth_clients" }

type Authorization struct {
	ID          string    `json:"id" gorm:"primaryKey"`
	ClientID    string    `json:"-"`
	RedirectURI string    `json:"redirectUri"`
	State       string    `json:"-"`
	Challenge   string    `json:"-"`
	Scope       string    `json:"scope"`
	ExpiresAt   time.Time `json:"expiresAt"`
}

func (Authorization) TableName() string { return "agent_oauth_requests" }

type Grant struct {
	AccountAccess      bool       `json:"accountAccess"`
	AutomaticExecution bool       `json:"automaticExecution"`
	ID                 string     `json:"id" gorm:"primaryKey"`
	UserID             string     `json:"-"`
	ClientID           string     `json:"-"`
	CanvasID           *string    `json:"canvasId"`
	Scope              string     `json:"scope"`
	CreatedAt          time.Time  `json:"createdAt"`
	ExpiresAt          time.Time  `json:"expiresAt"`
	RevokedAt          *time.Time `json:"revokedAt"`
}

func (Grant) TableName() string { return "agent_oauth_grants" }

type Code struct {
	Hash        string `gorm:"primaryKey"`
	GrantID     string
	RedirectURI string
	Challenge   string
	ExpiresAt   time.Time
}

func (Code) TableName() string { return "agent_oauth_codes" }

type Token struct {
	Hash      string `gorm:"primaryKey"`
	GrantID   string
	Kind      string
	ExpiresAt time.Time
	UsedAt    *time.Time
}

func (Token) TableName() string { return "agent_oauth_tokens" }

type TokenResponse struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int64  `json:"expires_in"`
	RefreshToken string `json:"refresh_token"`
	Scope        string `json:"scope"`
}

type Service struct {
	DB        *database.DB
	PublicURL string
}

func random() string {
	b := make([]byte, 32)
	if _, e := rand.Read(b); e != nil {
		panic(e)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

func digest(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }

func validUUID(s string) bool {
	if len(s) != 36 || s[8] != '-' || s[13] != '-' || s[18] != '-' || s[23] != '-' {
		return false
	}
	_, e := hex.DecodeString(strings.ReplaceAll(s, "-", ""))
	return e == nil
}

func ValidRedirect(raw string) bool {
	u, e := url.Parse(raw)
	if e != nil || len(raw) > 2048 || u.Host == "" || u.User != nil || u.Fragment != "" || u.Opaque != "" {
		return false
	}
	return u.Scheme == "https" ||
		(u.Scheme == "http" &&
			(u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1"))
}

func normalizeScope(raw string) (string, error) {
	fields := strings.Fields(raw)
	if len(fields) == 0 {
		return ReadScope + " " + RunScope, nil
	}
	for _, v := range fields {
		if v != ReadScope && v != RunScope {
			return "", ErrInvalid
		}
	}
	if slices.Contains(fields, RunScope) {
		return ReadScope + " " + RunScope, nil
	}
	return ReadScope, nil
}

func (g Grant) CanRun() bool        { return slices.Contains(strings.Fields(g.Scope), RunScope) }
func (s *Service) Resource() string { return s.PublicURL + "/api/v1/mcp" }

// Package feishu connects an OpenGenCanvas account to a user's read-only Feishu documents.
package feishu

import (
	"context"
	"crypto/cipher"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/platform"
)

var (
	ErrUnavailable     = errors.New("feishu_not_configured")
	ErrInvalid         = errors.New("invalid_feishu_request")
	ErrAuthorization   = errors.New("feishu_reauthorization_required")
	ErrConflict        = errors.New("feishu_connection_changed")
	ErrBusy            = errors.New("feishu_connection_busy")
	ErrProvider        = errors.New("feishu_unavailable")
	ErrPermission      = errors.New("feishu_document_forbidden")
	ErrUnsupported     = errors.New("feishu_document_unsupported")
	ErrDocumentChanged = errors.New("feishu_document_changed")
	ErrSetupExpired    = errors.New("feishu_setup_expired")
	ErrSetupDenied     = errors.New("feishu_setup_denied")
	ErrAccount         = errors.New("feishu_account_mismatch")
	ErrScope           = errors.New("feishu_additional_authorization_required")
	ErrCapability      = errors.New("feishu_capability_disabled")
)

const CallbackPath = "/api/v1/integrations/feishu/callback"

type Config struct{ AppID, AppSecret, PublicURL, EncryptionKey string }

type Service struct {
	db     *gorm.DB
	files  *assets.Service
	config Config
	cipher cipher.AEAD
	client *http.Client
}

// New only accepts fixed Feishu HTTPS endpoints. A transport can be injected by tests.
func New(db *gorm.DB, files *assets.Service, cfg Config, transport http.RoundTripper) (*Service, error) {
	if permissionCatalogErr != nil {
		return nil, permissionCatalogErr
	}
	s := &Service{db: db, files: files, config: cfg}
	if (cfg.AppID == "") != (cfg.AppSecret == "") {
		return nil, ErrUnavailable
	}
	if cfg.EncryptionKey != "" {
		var err error
		s.cipher, err = newCipher(cfg.EncryptionKey)
		if err != nil {
			return nil, err
		}
	}
	if transport == nil {
		transport = &http.Transport{Proxy: nil, TLSHandshakeTimeout: 5 * time.Second,
			ResponseHeaderTimeout: 15 * time.Second, IdleConnTimeout: 60 * time.Second}
	}
	s.client = &http.Client{Transport: transport, Timeout: 20 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	return s, nil
}

type connection struct {
	GrantGeneration      int64    `gorm:"default:1"`
	SelectedUserScopes   []string `gorm:"serializer:json;type:jsonb"`
	SelectedTenantScopes []string `gorm:"serializer:json;type:jsonb"`
	SelectedCapabilities []string `gorm:"serializer:json;type:jsonb"`
	UserID               string   `gorm:"primaryKey"`
	AppID                string
	Version              int64
	Status               string
	Credentials          string
	Application          string
	OpenID               string
	DisplayName          string
	Scopes               string
	ExpiresAt            time.Time
	RefreshDeadline      time.Time
	UpdatedAt            time.Time
}

func (connection) TableName() string { return "feishu_connections" }

type Status struct {
	CatalogVersion       string     `json:"catalogVersion"`
	SelectedUserScopes   []string   `json:"selectedUserScopes"`
	SelectedTenantScopes []string   `json:"selectedTenantScopes"`
	GrantedUserScopes    []string   `json:"grantedUserScopes"`
	Version              int64      `json:"version"`
	SelectedCapabilities []string   `json:"selectedCapabilities"`
	GrantedCapabilities  []string   `json:"grantedCapabilities"`
	Capabilities         []string   `json:"capabilities"`
	MissingScopes        []string   `json:"missingScopes"`
	ApplicationURL       string     `json:"applicationUrl,omitempty"`
	Available            bool       `json:"available"`
	State                string     `json:"state"`
	DisplayName          string     `json:"displayName"`
	HasApplication       bool       `json:"hasApplication"`
	Setup                *SetupView `json:"setup,omitempty"`
}

func (s *Service) Status(ctx context.Context, user string, session ...string) (Status, error) {
	result := Status{Available: s.cipher != nil, State: "disconnected",
		Capabilities: []string{}, GrantedCapabilities: []string{}, SelectedCapabilities: allCapabilities(),
		CatalogVersion: fullCatalog.Version, SelectedUserScopes: newConnection(user).SelectedUserScopes,
		SelectedTenantScopes: []string{}, GrantedUserScopes: []string{},
		MissingScopes: missingScopes("", allCapabilities())}
	var row connection
	err := s.db.WithContext(ctx).First(&row, "user_id = ?", user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return result, nil
	}
	if err != nil {
		return result, err
	}
	result.State, result.DisplayName = row.Status, row.DisplayName
	result.Version, result.SelectedCapabilities = row.Version, row.SelectedCapabilities
	result.SelectedUserScopes, result.SelectedTenantScopes = row.SelectedUserScopes, row.SelectedTenantScopes
	result.MissingScopes = missingUserScopes("", row.SelectedUserScopes)
	result.HasApplication = row.Application != "" || (row.AppID == s.config.AppID && s.config.AppSecret != "")
	if result.HasApplication {
		result.ApplicationURL = apiOrigin + "/app/" + url.PathEscape(row.AppID)
	}
	if !result.HasApplication && row.Status != "disconnected" {
		result.State = "reauth_required"
	}
	if row.Status == "refreshing" && row.RefreshDeadline.Before(time.Now()) {
		result.State = "reauth_required"
	}
	if result.HasApplication && len(row.SelectedUserScopes) == 0 && len(row.SelectedTenantScopes) > 0 {
		result.State = "application_ready"
	}
	if result.Available && row.Status == "connected" && result.HasApplication {
		result.GrantedCapabilities = grantCapabilities(row.Scopes)
		result.Capabilities = permittedCapabilities(row)
		result.GrantedUserScopes = strings.Fields(row.Scopes)
		result.MissingScopes = missingUserScopes(row.Scopes, row.SelectedUserScopes)
	}
	if len(session) > 0 {
		var err error
		result.Setup, err = s.currentSetup(ctx, row, session[0])
		if err != nil {
			return result, err
		}
	}
	return result, nil
}

func (s *Service) Disconnect(ctx context.Context, user string) error {
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, user); err != nil {
			return err
		}
		if err := tx.Where("user_id = ?", user).Delete(&oauthRequest{}).Error; err != nil {
			return err
		}
		if err := cancelSetups(tx, user); err != nil {
			return err
		}
		return tx.Model(&connection{}).Where("user_id = ?", user).Updates(map[string]any{
			"status": "disconnected", "application": "", "credentials": "", "open_id": "", "display_name": "",
			"scopes": "", "grant_generation": gorm.Expr("grant_generation + 1"),
			"version": gorm.Expr("version + 1"), "updated_at": time.Now(),
		}).Error
	})
}

func activeSession(tx *gorm.DB, user, sessionHash string) error {
	var account auth.User
	err := tx.Clauses(clause.Locking{Strength: "SHARE"}).
		First(&account, "id = ? AND disabled = false", user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return auth.ErrUnauthorized
	}
	if err != nil {
		return err
	}
	var session auth.Session
	err = tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&session,
		"token_hash = ? AND user_id = ? AND expires_at > ?", sessionHash, user, time.Now()).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return auth.ErrUnauthorized
	}
	if err != nil {
		return err
	}
	return nil
}

func digest(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

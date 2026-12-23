package feishu

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
)

const accountsOrigin = "https://accounts.feishu.cn"
const registrationEndpoint = accountsOrigin + "/oauth/v1/app/registration"
const deviceEndpoint = accountsOrigin + "/oauth/v1/device_authorization"
const deviceTokenEndpoint = accountsOrigin + "/oauth/v3/token"

// Application credentials are always encrypted separately from user tokens.
type application struct {
	ID      string `json:"id"`
	Secret  string `json:"secret"`
	OwnerID string `json:"ownerId"`
}
type setupPayload struct {
	DeviceCode string `json:"deviceCode"`
}

type setupRequest struct {
	UserID            string `gorm:"primaryKey"`
	RequestID         string `gorm:"primaryKey"`
	SessionHash       string
	ConnectionVersion int64
	RequestedScopes   string
	Step              string
	State             string
	Payload           string
	VerificationURL   string
	ErrorCode         string
	IntervalSeconds   int
	ExpiresAt         time.Time
	NextPollAt        time.Time
	LeaseUntil        time.Time
	Nonce             string
	CreatedAt         time.Time
	UpdatedAt         time.Time
}

func (setupRequest) TableName() string { return "feishu_setup_requests" }

type SetupView struct {
	UserAuthorizationRequired bool      `json:"userAuthorizationRequired"`
	RequestID                 string    `json:"requestId"`
	Step                      string    `json:"step"`
	State                     string    `json:"state"`
	VerificationURL           string    `json:"verificationUrl,omitempty"`
	ErrorCode                 string    `json:"errorCode,omitempty"`
	ExpiresAt                 time.Time `json:"expiresAt"`
	PollAfterMS               int64     `json:"pollAfterMs"`
}

func setupView(row setupRequest) SetupView {
	state := row.State
	if state == "starting" || state == "polling" {
		state = "pending"
	}
	after := max(time.Until(row.NextPollAt).Milliseconds(), 1000)
	if state != "pending" {
		after = 0
	}
	return SetupView{RequestID: row.RequestID, Step: row.Step, State: state,
		UserAuthorizationRequired: row.RequestedScopes != "",
		VerificationURL:           row.VerificationURL, ErrorCode: row.ErrorCode,
		ExpiresAt: row.ExpiresAt, PollAfterMS: after}
}
func cancelSetups(tx *gorm.DB, user string) error {
	return tx.Model(&setupRequest{}).Where("user_id = ? AND state IN ?", user,
		[]string{"starting", "pending", "polling"}).Updates(map[string]any{
		"state": "failed", "error_code": ErrConflict.Error(), "payload": "", "verification_url": "", "nonce": "",
		"updated_at": time.Now()}).Error
}
func (s *Service) currentSetup(ctx context.Context, conn connection, session string) (*SetupView, error) {
	var row setupRequest
	err := s.db.WithContext(ctx).Where(
		"user_id = ? AND session_hash = ? AND connection_version = ? AND state IN ? AND expires_at > ?",
		conn.UserID, digest(session), conn.Version, []string{"starting", "pending", "polling"}, time.Now()).
		Order("created_at DESC").First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	view := setupView(row)
	return &view, nil
}
func (s *Service) application(row connection) (application, error) {
	var app application
	if row.Application != "" {
		if err := s.open(row.Application, "application:"+row.UserID, &app); err != nil {
			return app, err
		}
		if app.ID == "" || app.Secret == "" || app.ID != row.AppID {
			return app, ErrAuthorization
		}
		return app, nil
	}
	// Existing preconfigured grants keep working; the guided UI never asks for these values.
	if row.AppID == s.config.AppID && s.config.AppSecret != "" {
		return application{ID: s.config.AppID, Secret: s.config.AppSecret}, nil
	}
	return app, ErrAuthorization
}

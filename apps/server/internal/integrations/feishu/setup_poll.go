package feishu

import (
	"context"
	"errors"
	"net/url"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
)

func (s *Service) PollSetup(ctx context.Context, user, session, id string) (SetupView, error) {
	if s.cipher == nil {
		return SetupView{}, ErrUnavailable
	}
	if !validRequestID(id) {
		return SetupView{}, ErrInvalid
	}
	row, claimed, err := s.claimSetup(ctx, user, session, id)
	if err != nil {
		return SetupView{}, err
	}
	if !claimed {
		return setupView(row), nil
	}
	var payload setupPayload
	if e := s.open(row.Payload, "setup:"+user+":"+id, &payload); e != nil {
		s.failSetup(ctx, row, e)
		return SetupView{}, e
	}
	var conn connection
	if e := s.db.WithContext(ctx).First(&conn, "user_id=?", user).Error; e != nil {
		return SetupView{}, e
	}
	response, err := s.pollRemote(ctx, row, conn, payload.DeviceCode)
	if err != nil {
		s.failSetup(ctx, row, err)
		return SetupView{}, err
	}
	if response.Error == "authorization_pending" || response.Error == "slow_down" {
		return s.deferSetup(ctx, row, session, response.Error == "slow_down")
	}
	if err := setupRemoteError(response); err != nil {
		s.failSetup(ctx, row, err)
		return SetupView{}, err
	}
	var view SetupView
	if row.Step == "application" {
		view, err = s.completeApplication(ctx, row, session, response)
	} else {
		view, err = s.completeAuthorization(ctx, row, session, conn, response)
	}
	if err != nil {
		s.failSetup(ctx, row, err)
	}
	return view, err
}

func (s *Service) claimSetup(ctx context.Context, user, session, id string) (setupRequest, bool, error) {
	var row setupRequest
	claimed := false
	nonce, err := randomToken()
	if err != nil {
		return row, false, err
	}
	err = s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := activeSession(tx, user, digest(session)); e != nil {
			return e
		}
		if e := tx.First(&row, "user_id=? AND request_id=? AND session_hash=?",
			user, id, digest(session)).Error; e != nil {
			if errors.Is(e, gorm.ErrRecordNotFound) {
				return ErrInvalid
			}
			return e
		}
		if row.State == "failed" || row.State == "complete" {
			return nil
		}
		if e := s.checkSetup(tx, row, session); e != nil {
			return e
		}
		// Re-read after acquiring the shared connection lock: other pollers may have completed meanwhile.
		if e := tx.First(&row, "user_id=? AND request_id=?", user, id).Error; e != nil {
			return e
		}
		if row.State == "failed" || row.State == "complete" {
			return nil
		}
		var e error
		claimed, e = claimSetupLocked(tx, &row, nonce)
		return e
	})
	return row, claimed, err
}

func (s *Service) pollRemote(ctx context.Context, row setupRequest, conn connection,
	device string) (setupResponse, error) {
	var result setupResponse
	form := url.Values{"action": {"poll"}, "device_code": {device}}
	endpoint := registrationEndpoint
	if row.Step == "authorization" {
		app, err := s.application(conn)
		if err != nil {
			return result, err
		}
		endpoint = deviceTokenEndpoint
		form = url.Values{"grant_type": {"urn:ietf:params:oauth:grant-type:device_code"}, "device_code": {device},
			"client_id": {app.ID}, "client_secret": {app.Secret}}
	}
	err := s.form(ctx, endpoint, form, nil, &result)
	return result, err
}
func setupRemoteError(result setupResponse) error {
	switch result.Error {
	case "":
		if result.Code != 0 {
			return ErrProvider
		}
		return nil
	case "access_denied":
		return ErrSetupDenied
	case "expired_token", "invalid_grant":
		return ErrSetupExpired
	default:
		return ErrProvider
	}
}
func (s *Service) deferSetup(ctx context.Context, row setupRequest, session string, slow bool) (SetupView, error) {
	if slow {
		row.IntervalSeconds = min(row.IntervalSeconds+5, 60)
	}
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := s.checkSetup(tx, row, session); e != nil {
			return e
		}
		next := time.Now().Add(time.Duration(row.IntervalSeconds) * time.Second)
		result := tx.Model(&setupRequest{}).Where("user_id=? AND request_id=? AND nonce=? AND state='polling'",
			row.UserID, row.RequestID, row.Nonce).Updates(map[string]any{"state": "pending", "nonce": "",
			"next_poll_at": next, "interval_seconds": row.IntervalSeconds, "updated_at": time.Now()})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrConflict
		}
		row.State, row.NextPollAt = "pending", next
		return nil
	})
	return setupView(row), err
}

func expireSetup(tx *gorm.DB, row *setupRequest) error {
	row.State, row.ErrorCode, row.Payload, row.VerificationURL = "failed", ErrSetupExpired.Error(), "", ""
	return tx.Model(row).Updates(map[string]any{"state": row.State, "error_code": row.ErrorCode,
		"payload": "", "verification_url": "", "nonce": "",
		"updated_at": time.Now()}).Error
}

func claimSetupLocked(tx *gorm.DB, row *setupRequest, nonce string) (bool, error) {
	if time.Now().After(row.ExpiresAt) || row.State == "starting" && time.Now().After(row.LeaseUntil) {
		return false, expireSetup(tx, row)
	}
	if row.State == "starting" || time.Now().Before(row.NextPollAt) ||
		row.State == "polling" && time.Now().Before(row.LeaseUntil) {
		return false, nil
	}
	result := tx.Model(row).Where("state IN ?", []string{"pending", "polling"}).Updates(map[string]any{
		"state": "polling", "nonce": nonce, "lease_until": time.Now().Add(45 * time.Second),
		"next_poll_at": time.Now().Add(time.Duration(row.IntervalSeconds) * time.Second), "updated_at": time.Now()})
	if result.Error != nil {
		return false, result.Error
	}
	if result.RowsAffected != 1 {
		return false, ErrConflict
	}
	row.State, row.Nonce = "polling", nonce
	return true, nil
}

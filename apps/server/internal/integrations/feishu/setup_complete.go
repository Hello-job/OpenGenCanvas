package feishu

import (
	"context"
	"strings"
	"time"

	"gorm.io/gorm"
)

func (s *Service) completeApplication(ctx context.Context, row setupRequest, session string,
	result setupResponse) (SetupView, error) {
	if result.ClientID == "" || result.ClientSecret == "" {
		return s.deferSetup(ctx, row, session, false)
	}
	if result.UserInfo.Brand != "" && result.UserInfo.Brand != "feishu" {
		return SetupView{}, ErrAccount
	}
	if len(result.ClientID) > 128 || len(result.ClientSecret) > 512 ||
		strings.ContainsAny(result.ClientID+result.ClientSecret, "\r\n\t ") {
		return SetupView{}, ErrProvider
	}
	app := application{ID: result.ClientID, Secret: result.ClientSecret, OwnerID: result.UserInfo.OpenID}
	encrypted, err := s.seal(app, "application:"+row.UserID)
	if err != nil {
		return SetupView{}, err
	}
	err = s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := s.checkSetup(tx, row, session); e != nil {
			return e
		}
		if e := finishSetup(tx, &row); e != nil {
			return e
		}
		return tx.Model(&connection{}).Where("user_id=? AND version=?", row.UserID, row.ConnectionVersion).
			Updates(map[string]any{"application": encrypted, "app_id": app.ID,
				"credentials": "", "status": "reauth_required",
				"grant_generation": gorm.Expr("grant_generation + 1"),
				"open_id":          "", "display_name": "",
				"scopes": "", "version": gorm.Expr("version+1"),
				"updated_at": time.Now()}).Error
	})
	return setupView(row), err
}

func (s *Service) completeAuthorization(ctx context.Context, row setupRequest, session string,
	conn connection, result setupResponse) (SetupView, error) {
	token := result.tokenResponse
	token.Code, token.Error, token.ExpiresIn = result.Code, result.Error, int64(result.ExpiresIn)
	if !validTokenResponse(token) {
		return SetupView{}, ErrAuthorization
	}
	if !hasScopes(token.Scope) {
		return SetupView{}, ErrPermission
	}
	app, err := s.application(conn)
	if err != nil {
		return SetupView{}, err
	}
	name, openID, err := s.identity(ctx, token.AccessToken)
	if err != nil {
		return SetupView{}, err
	}
	if app.OwnerID != "" && app.OwnerID != openID {
		return SetupView{}, ErrAccount
	}
	encrypted, err := s.seal(token, row.UserID)
	if err != nil {
		return SetupView{}, err
	}
	err = s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := s.checkSetup(tx, row, session); e != nil {
			return e
		}
		if e := finishSetup(tx, &row); e != nil {
			return e
		}
		return tx.Model(&connection{}).Where("user_id=? AND version=?", row.UserID, row.ConnectionVersion).
			Updates(map[string]any{"credentials": encrypted, "status": "connected",
				"grant_generation": gorm.Expr("grant_generation + 1"),
				"open_id":          openID, "display_name": name,
				"scopes": token.Scope, "expires_at": time.Now().Add(time.Duration(token.ExpiresIn) * time.Second),
				"version":    gorm.Expr("version+1"),
				"updated_at": time.Now()}).Error
	})
	return setupView(row), err
}
func finishSetup(tx *gorm.DB, row *setupRequest) error {
	result := tx.Model(&setupRequest{}).Where("user_id=? AND request_id=? AND nonce=? AND state='polling'",
		row.UserID, row.RequestID, row.Nonce).Updates(map[string]any{"state": "complete", "payload": "",
		"verification_url": "", "nonce": "",
		"updated_at": time.Now()})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrConflict
	}
	row.State, row.Payload, row.VerificationURL = "complete", "", ""
	return nil
}

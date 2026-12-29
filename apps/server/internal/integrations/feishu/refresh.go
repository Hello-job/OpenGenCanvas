package feishu

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/platform"
)

func (s *Service) access(ctx context.Context, user string, capabilities ...string) (connection, tokenResponse, error) {
	var row connection
	var token tokenResponse
	if s.cipher == nil {
		return row, token, ErrUnavailable
	}
	err := s.db.WithContext(ctx).First(&row, "user_id = ?", user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return row, token, ErrAuthorization
	}
	if err != nil {
		return row, token, err
	}
	if err := checkBoundGrant(ctx, row, capabilities); err != nil {
		return row, token, err
	}
	if row.Status == "refreshing" && row.RefreshDeadline.After(time.Now()) {
		return row, token, ErrBusy
	}
	if row.Status != "connected" {
		return row, token, ErrAuthorization
	}
	for _, capability := range capabilities {
		if !enabled(row, capability) {
			return row, token, ErrCapability
		}
	}
	if _, err := s.application(row); err != nil {
		return row, token, err
	}
	if err := s.open(row.Credentials, user, &token); err != nil {
		return row, token, err
	}
	if row.ExpiresAt.After(time.Now().Add(time.Minute)) {
		return row, token, nil
	}
	return s.refresh(ctx, row, token)
}

// Claim a refresh before network I/O; never replay a refresh token after an uncertain response.
func (s *Service) refresh(ctx context.Context, row connection, old tokenResponse) (connection, tokenResponse, error) {
	claim := s.db.WithContext(ctx).Model(&connection{}).
		Where("user_id = ? AND version = ? AND status = 'connected'", row.UserID, row.Version).
		Updates(map[string]any{"status": "refreshing", "version": gorm.Expr("version + 1"),
			"refresh_deadline": time.Now().Add(time.Minute), "updated_at": time.Now()})
	if claim.Error != nil {
		return row, tokenResponse{}, claim.Error
	}
	if claim.RowsAffected != 1 {
		return row, tokenResponse{}, ErrConflict
	}
	row.Version++
	token, err := s.refreshToken(ctx, row, old.RefreshToken)
	if token.Scope == "" {
		token.Scope = old.Scope
	}
	if err == nil && !hasScopes(token.Scope) {
		err = ErrPermission
	}
	var encrypted string
	if err == nil {
		encrypted, err = s.seal(token, row.UserID)
	}
	if err != nil {
		// The original request may be cancelled. A bounded independent context clears unusable credentials.
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = s.invalidate(cleanup, row)
		return row, tokenResponse{}, ErrAuthorization
	}
	expires := time.Now().Add(time.Duration(token.ExpiresIn) * time.Second)
	result := s.db.WithContext(ctx).Model(&connection{}).
		Where("user_id = ? AND version = ? AND status = 'refreshing'", row.UserID, row.Version).
		Updates(map[string]any{"status": "connected", "credentials": encrypted, "expires_at": expires,
			"scopes": token.Scope, "updated_at": time.Now()})
	if result.Error != nil {
		return row, tokenResponse{}, result.Error
	}
	if result.RowsAffected != 1 {
		return row, tokenResponse{}, ErrConflict
	}
	row.Status, row.ExpiresAt, row.Scopes = "connected", expires, token.Scope
	return row, token, nil
}

func (s *Service) invalidate(ctx context.Context, row connection) error {
	return s.db.WithContext(ctx).Model(&connection{}).
		Where("user_id = ? AND version = ?", row.UserID, row.Version).
		Updates(map[string]any{"status": "reauth_required", "credentials": "", "updated_at": time.Now()}).Error
}

// lockConnection serializes snapshot writes against disconnect/reconnect and account changes.
func (s *Service) lockConnection(tx *gorm.DB, row connection, session string) error {
	if err := platform.LockUser(tx, row.UserID); err != nil {
		return err
	}
	if err := activeSession(tx, row.UserID, digest(session)); err != nil {
		return err
	}
	return s.lockGrant(tx, row)
}

func (s *Service) lockGrant(tx *gorm.DB, row connection) error {
	var current connection
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		First(&current, "user_id = ?", row.UserID).Error; err != nil {
		return err
	}
	if current.Version != row.Version || current.AppID != row.AppID ||
		current.Application != row.Application || current.Status != "connected" {
		return ErrConflict
	}
	return nil
}

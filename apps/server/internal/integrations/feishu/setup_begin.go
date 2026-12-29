package feishu

import (
	"context"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/platform"
)

func (s *Service) BeginSetup(ctx context.Context, user, session, id, step string) (SetupView, error) {
	if s.cipher == nil {
		return SetupView{}, ErrUnavailable
	}
	if !validRequestID(id) || step != "application" && step != "authorization" {
		return SetupView{}, ErrInvalid
	}
	row, conn, fresh, err := s.reserveSetup(ctx, user, session, id, step)
	if err != nil {
		return SetupView{}, err
	}
	if !fresh {
		return setupView(row), nil
	}
	result, target, err := s.beginRemote(ctx, row, conn)
	if err != nil {
		s.failSetup(ctx, row, err)
		return SetupView{}, err
	}
	payload, err := s.seal(setupPayload{DeviceCode: result.DeviceCode}, "setup:"+user+":"+id)
	if err != nil {
		s.failSetup(ctx, row, err)
		return SetupView{}, err
	}
	lifetime, interval := remoteTiming(result)
	err = s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := s.checkSetup(tx, row, session); e != nil {
			return e
		}
		result := tx.Model(&setupRequest{}).Where("user_id=? AND request_id=? AND nonce=? AND state='starting'",
			user, id, row.Nonce).Updates(map[string]any{"state": "pending", "payload": payload,
			"verification_url": target, "interval_seconds": interval, "expires_at": time.Now().Add(lifetime),
			"next_poll_at": time.Now().Add(time.Duration(interval) * time.Second), "nonce": "",
			"updated_at": time.Now()})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrConflict
		}
		return tx.First(&row, "user_id=? AND request_id=?", user, id).Error
	})
	if err != nil {
		s.failSetup(ctx, row, err)
		return SetupView{}, err
	}
	return setupView(row), nil
}

func (s *Service) reserveSetup(ctx context.Context, user, session, id, step string) (
	setupRequest, connection, bool, error) {
	row := setupRequest{}
	conn := connection{}
	fresh := false
	nonce, err := randomToken()
	if err != nil {
		return row, conn, false, err
	}
	err = s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := activeSession(tx, user, digest(session)); e != nil {
			return e
		}
		e := tx.First(&row, "user_id=? AND request_id=?", user, id).Error
		if e == nil {
			if row.SessionHash != digest(session) || row.Step != step {
				return ErrConflict
			}
			return nil
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		conn, e = s.prepareSetupConnection(tx, user, step)
		if e != nil {
			return e
		}
		requested := strings.Join(conn.SelectedUserScopes, " ")
		if requested == "" && (step == "authorization" || len(conn.SelectedTenantScopes) == 0) {
			return ErrInvalid
		}
		row = setupRequest{UserID: user, RequestID: id, SessionHash: digest(session), ConnectionVersion: conn.Version,
			RequestedScopes: requested,
			Step:            step, State: "starting", IntervalSeconds: 5, ExpiresAt: time.Now().Add(10 * time.Minute),
			NextPollAt: time.Now().Add(5 * time.Second), LeaseUntil: time.Now().Add(30 * time.Second), Nonce: nonce}
		if e := tx.Create(&row).Error; e != nil {
			return e
		}
		fresh = true
		return nil
	})
	return row, conn, fresh, err
}

func (s *Service) checkSetup(tx *gorm.DB, row setupRequest, session string) error {
	if err := platform.LockUser(tx, row.UserID); err != nil {
		return err
	}
	if row.SessionHash != digest(session) {
		return ErrConflict
	}
	if err := activeSession(tx, row.UserID, row.SessionHash); err != nil {
		return err
	}
	var conn connection
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&conn, "user_id=?", row.UserID).Error; err != nil {
		return err
	}
	if conn.Version != row.ConnectionVersion {
		return ErrConflict
	}
	return nil
}

func setupError(err error) string {
	switch {
	case errors.Is(err, ErrSetupExpired):
		return ErrSetupExpired.Error()
	case errors.Is(err, ErrSetupDenied):
		return ErrSetupDenied.Error()
	case errors.Is(err, ErrPermission):
		return ErrPermission.Error()
	case errors.Is(err, ErrScope):
		return ErrScope.Error()
	case errors.Is(err, ErrAccount):
		return ErrAccount.Error()
	case errors.Is(err, ErrConflict):
		return ErrConflict.Error()
	default:
		return ErrProvider.Error()
	}
}
func (s *Service) failSetup(ctx context.Context, row setupRequest, cause error) {
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	s.db.WithContext(cleanup).Model(&setupRequest{}).
		Where("user_id=? AND request_id=? AND nonce=? AND state IN ?", row.UserID, row.RequestID, row.Nonce,
			[]string{"starting", "polling"}).Updates(map[string]any{"state": "failed", "error_code": setupError(cause),
		"payload": "", "verification_url": "", "nonce": "",
		"updated_at": time.Now()})
}

func (s *Service) CancelSetup(ctx context.Context, user, session, id string) error {
	if !validRequestID(id) {
		return ErrInvalid
	}
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := activeSession(tx, user, digest(session)); e != nil {
			return e
		}
		var row setupRequest
		if e := tx.First(&row, "user_id=? AND request_id=? AND session_hash=?",
			user, id, digest(session)).Error; e != nil {
			if errors.Is(e, gorm.ErrRecordNotFound) {
				return ErrInvalid
			}
			return e
		}
		return tx.Model(&row).Updates(map[string]any{"state": "failed", "error_code": ErrSetupDenied.Error(),
			"payload": "", "verification_url": "", "nonce": "",
			"updated_at": time.Now()}).Error
	})
}

func (s *Service) prepareSetupConnection(tx *gorm.DB, user, step string) (connection, error) {
	conn := newConnection(user)
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&conn).Error; err != nil {
		return conn, err
	}
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&conn, "user_id=?", user).Error; err != nil {
		return conn, err
	}
	if step == "authorization" {
		if _, err := s.application(conn); err != nil {
			return conn, err
		}
	}
	if err := cancelSetups(tx, user); err != nil {
		return conn, err
	}
	if err := tx.Where("user_id=?", user).Delete(&oauthRequest{}).Error; err != nil {
		return conn, err
	}
	conn.Version++
	return conn, tx.Model(&conn).Update("version", conn.Version).Error
}

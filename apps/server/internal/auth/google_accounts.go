package auth

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
)

func (s *Service) LoginGoogle(ctx context.Context, raw, credential string) (User, string, error) {
	challenge, payload, err := s.validateGoogle(ctx, "login", "", "", raw, credential)
	if err != nil {
		return User{}, "", err
	}
	var identity GoogleIdentity
	err = s.DB.WithContext(ctx).Where("subject = ?", payload.Subject).Take(&identity).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return User{}, "", ErrGoogleUnlinked
	}
	if err != nil {
		return User{}, "", err
	}
	var user User
	session := token()
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		user, err = lockUser(tx, identity.UserID)
		if err != nil {
			return err
		}
		if user.Disabled {
			return ErrCredentials
		}
		// Recheck the identity under the same user lock as unlinking.
		err = tx.Where("subject = ? AND user_id = ?", payload.Subject, user.ID).Take(&GoogleIdentity{}).Error
		if err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrGoogleUnlinked
			}
			return err
		}
		if err := consumeGoogle(tx, challenge); err != nil {
			return err
		}
		created := Session{TokenHash: digest(session), UserID: user.ID, ExpiresAt: time.Now().Add(SessionTTL)}
		return tx.Create(&created).Error
	})
	if err != nil {
		return User{}, "", err
	}
	return user, session, nil
}

func (s *Service) LinkGoogle(ctx context.Context, userID, session, raw, credential string) (GoogleLink, error) {
	challenge, payload, err := s.validateGoogle(ctx, "bind", userID, session, raw, credential)
	if err != nil {
		return GoogleLink{}, err
	}
	email, _ := payload.Claims["email"].(string)
	email, _ = NormalizeEmail(email)
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		user, err := lockUser(tx, userID)
		if err != nil {
			return err
		}
		if user.Disabled {
			return ErrUnauthorized
		}
		if err := requireSession(tx, userID, session); err != nil {
			return err
		}
		if err := consumeGoogle(tx, challenge); err != nil {
			return err
		}
		var existing GoogleIdentity
		err = tx.Where("user_id = ?", userID).Take(&existing).Error
		if err == nil {
			if existing.Subject != payload.Subject {
				return ErrGoogleConflict
			}
			return tx.Model(&existing).Update("email", email).Error
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		return tx.Create(&GoogleIdentity{Subject: payload.Subject, UserID: userID, Email: email}).Error
	})
	if errors.Is(accountError(err), ErrConflict) {
		err = ErrGoogleConflict
	}
	if err != nil {
		return GoogleLink{}, err
	}
	return GoogleLink{Configured: true, Email: email}, nil
}

func (s *Service) UnlinkGoogle(ctx context.Context, userID, session string) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		user, err := lockUser(tx, userID)
		if err != nil {
			return err
		}
		if user.Disabled {
			return ErrUnauthorized
		}
		if err := requireSession(tx, userID, session); err != nil {
			return err
		}
		if err := tx.Where("user_id = ?", userID).Delete(&GoogleIdentity{}).Error; err != nil {
			return err
		}
		if err := tx.Where("user_id = ?", userID).Delete(&GoogleAuthChallenge{}).Error; err != nil {
			return err
		}
		// A disconnected identity must not leave previously issued sessions valid.
		return tx.Where("user_id = ?", userID).Delete(&Session{}).Error
	})
}

func (s *Service) CancelGoogle(ctx context.Context, raw string) error {
	if len(raw) != 43 {
		return nil
	}
	return s.DB.WithContext(ctx).Where("token_hash = ?", digest(raw)).Delete(&GoogleAuthChallenge{}).Error
}

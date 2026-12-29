package connectors

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/auth"
)

func (s *Service) Exchange(
	ctx context.Context,
	kind, credential, client, redirect, verifier, resource, scope string,
) (TokenResponse, error) {
	if resource != s.Resource() || len(credential) != 43 || len(client) > 100 ||
		(kind != "authorization_code" && kind != "refresh_token") {
		return TokenResponse{}, ErrGrant
	}
	var out TokenResponse
	var replay bool
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var grantID string
		if kind == "authorization_code" {
			var c Code
			if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
				First(&c, "hash = ? AND expires_at > ?", digest(credential), time.Now()).Error; e != nil {
				if errors.Is(e, gorm.ErrRecordNotFound) {
					return ErrGrant
				}
				return e
			}
			h := sha256.Sum256([]byte(verifier))
			if len(verifier) < 43 || len(verifier) > 128 || c.RedirectURI != redirect ||
				c.Challenge != base64.RawURLEncoding.EncodeToString(h[:]) {
				return ErrGrant
			}
			grantID = c.GrantID
			if e := tx.Delete(&c).Error; e != nil {
				return e
			}
		} else {
			var token Token
			if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
				First(&token, "hash = ? AND kind = 'refresh' AND expires_at > ?",
					digest(credential), time.Now()).Error; e != nil {
				if errors.Is(e, gorm.ErrRecordNotFound) {
					return ErrGrant
				}
				return e
			}
			grantID = token.GrantID
			if token.UsedAt != nil {
				// Commit revocation on refresh-token replay; never roll it back with an error.
				var g Grant
				if e := tx.First(&g, "id = ? AND client_id = ?", grantID, client).Error; e != nil {
					return ErrGrant
				}
				replay = true
				return tx.Model(&g).Update("revoked_at", time.Now().UTC()).Error
			}
			if e := tx.Model(&token).Update("used_at", time.Now().UTC()).Error; e != nil {
				return e
			}
		}
		g, e := liveGrant(tx, grantID, client)
		if e != nil {
			return e
		}
		if scope != "" && scope != g.Scope {
			return ErrGrant
		}
		out = TokenResponse{
			AccessToken:  random(),
			TokenType:    "Bearer",
			ExpiresIn:    int64(AccessTTL.Seconds()),
			RefreshToken: random(),
			Scope:        g.Scope,
		}
		expires := time.Now().UTC().Add(AccessTTL)
		if expires.After(g.ExpiresAt) {
			expires = g.ExpiresAt
		}
		out.ExpiresIn = max(0, int64(time.Until(expires).Seconds()))
		return tx.Create(&[]Token{
			{
				Hash:      digest(out.AccessToken),
				GrantID:   g.ID,
				Kind:      "access",
				ExpiresAt: expires,
			},
			{
				Hash:      digest(out.RefreshToken),
				GrantID:   g.ID,
				Kind:      "refresh",
				ExpiresAt: g.ExpiresAt,
			},
		}).Error
	})
	if replay {
		return TokenResponse{}, ErrGrant
	}
	return out, e
}

func (s *Service) Authenticate(ctx context.Context, raw string) (Grant, time.Time, error) {
	var g Grant
	var token Token
	if len(raw) != 43 {
		return g, time.Time{}, auth.ErrUnauthorized
	}
	e := s.DB.ORM.WithContext(ctx).First(&token, "hash = ? AND kind = 'access' AND expires_at > ?", digest(raw), time.Now()).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return g, time.Time{}, auth.ErrUnauthorized
	}
	if e != nil {
		return g, time.Time{}, e
	}
	e = s.DB.ORM.WithContext(ctx).First(&g, "id = ? AND revoked_at IS NULL AND expires_at > ?", token.GrantID, time.Now()).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return g, time.Time{}, auth.ErrUnauthorized
	}
	if e != nil {
		return g, time.Time{}, e
	}
	return g, token.ExpiresAt, activeUser(s.DB.ORM.WithContext(ctx), g.UserID, false)
}

func (s *Service) RevokeToken(ctx context.Context, raw, client string) error {
	if len(raw) != 43 {
		return nil
	}
	return s.DB.ORM.WithContext(ctx).
		Model(&Grant{}).
		Where("client_id = ? AND id IN (?)", client,
			s.DB.ORM.Model(&Token{}).Select("grant_id").Where("hash = ?", digest(raw))).
		Update("revoked_at", time.Now().UTC()).Error
}

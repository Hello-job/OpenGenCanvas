package connectors

import (
	"context"
	"encoding/base64"
	"net/url"
	"slices"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (s *Service) Register(ctx context.Context, name string, redirects []string) (Client, error) {
	if strings.TrimSpace(name) == "" || len(name) > 100 || len(redirects) < 1 || len(redirects) > 8 {
		return Client{}, ErrInvalid
	}
	for _, v := range redirects {
		if !ValidRedirect(v) {
			return Client{}, ErrInvalid
		}
	}
	c := Client{
		ID:           random(),
		Name:         strings.TrimSpace(name),
		RedirectURIs: redirects,
	}
	return c, s.DB.ORM.WithContext(ctx).Create(&c).Error
}

func (s *Service) Begin(
	ctx context.Context,
	clientID, redirect, state, challenge, method, scope, resource string,
) (Authorization, error) {
	var c Client
	if resource != s.Resource() || method != "S256" || len(state) > 2048 || len(challenge) != 43 {
		return Authorization{}, ErrInvalid
	}
	if b, e := base64.RawURLEncoding.DecodeString(challenge); e != nil || len(b) != 32 {
		return Authorization{}, ErrInvalid
	}
	if e := s.DB.ORM.WithContext(ctx).First(&c, "id = ?", clientID).Error; e != nil {
		return Authorization{}, lookup(e)
	}
	if !slices.Contains(c.RedirectURIs, redirect) {
		return Authorization{}, ErrInvalid
	}
	scope, e := normalizeScope(scope)
	if e != nil {
		return Authorization{}, e
	}
	a := Authorization{
		ID:          random(),
		ClientID:    c.ID,
		RedirectURI: redirect,
		State:       state,
		Challenge:   challenge,
		Scope:       scope,
		ExpiresAt:   time.Now().UTC().Add(10 * time.Minute),
	}
	return a, s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := tx.Where("expires_at < ?", time.Now()).Delete(&Authorization{}).Error; e != nil {
			return e
		}
		return tx.Create(&a).Error
	})
}

type Consent struct {
	Authorization
	ClientName string `json:"clientName"`
}

func (s *Service) Consent(ctx context.Context, id string) (Consent, error) {
	var out Consent
	e := s.DB.ORM.WithContext(ctx).
		Table("agent_oauth_requests a").
		Select("a.*, c.name AS client_name").
		Joins("JOIN agent_oauth_clients c ON c.id = a.client_id").
		Where("a.id = ? AND a.expires_at > ?", id, time.Now()).
		Take(&out).Error
	return out, lookup(e)
}

func (s *Service) Decide(
	ctx context.Context,
	user, request string,
	approve bool,
	canvasID string,
	accountAccess bool,
) (string, error) {
	if accountAccess && canvasID != "" {
		return "", ErrInvalid
	}
	var target string
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Account reset/disable and consent use the same user row lock.
		if e := activeUser(tx, user, true); e != nil {
			return e
		}
		var a Authorization
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			First(&a, "id = ? AND expires_at > ?", request, time.Now()).Error; e != nil {
			return lookup(e)
		}
		u, _ := url.Parse(a.RedirectURI)
		q := u.Query()
		q.Set("state", a.State)
		q.Set("iss", s.PublicURL)
		if approve {
			g := Grant{
				ID:            random(),
				UserID:        user,
				ClientID:      a.ClientID,
				Scope:         a.Scope,
				AccountAccess: accountAccess,
				ExpiresAt:     time.Now().UTC().Add(GrantTTL),
			}
			g.AutomaticExecution = g.CanRun()
			if canvasID != "" {
				var n int64
				if e := tx.Table("canvases").Where("id = ? AND owner_id = ?", canvasID, user).Count(&n).Error; e != nil {
					return e
				}
				if n != 1 {
					return ErrNotFound
				}
				g.CanvasID = &canvasID
			}
			if e := tx.Create(&g).Error; e != nil {
				return e
			}
			raw := random()
			code := Code{
				Hash:        digest(raw),
				GrantID:     g.ID,
				RedirectURI: a.RedirectURI,
				Challenge:   a.Challenge,
				ExpiresAt:   time.Now().UTC().Add(time.Minute),
			}
			if e := tx.Create(&code).Error; e != nil {
				return e
			}
			q.Set("code", raw)
		} else {
			q.Set("error", "access_denied")
		}
		if e := tx.Delete(&a).Error; e != nil {
			return e
		}
		u.RawQuery = q.Encode()
		target = u.String()
		return nil
	})
	return target, e
}

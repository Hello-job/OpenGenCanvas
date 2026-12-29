package connectors

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/auth"
)

type Connection struct {
	Grant
	ClientName string `json:"clientName"`
}

func (s *Service) Connections(ctx context.Context, user string) ([]Connection, error) {
	rows := []Connection{}
	e := s.DB.ORM.WithContext(ctx).
		Table("agent_oauth_grants g").
		Select("g.*, c.name AS client_name").
		Joins("JOIN agent_oauth_clients c ON c.id = g.client_id").
		Where("g.user_id = ? AND g.revoked_at IS NULL AND g.expires_at > ?", user, time.Now()).
		Order("g.created_at DESC").
		Limit(100).
		Find(&rows).Error
	return rows, e
}

func (s *Service) Revoke(ctx context.Context, user, id string) error {
	r := s.DB.ORM.WithContext(ctx).Model(&Grant{}).Where("id = ? AND user_id = ?", id, user).Update("revoked_at", time.Now().UTC())
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return ErrNotFound
	}
	return nil
}

// AllowAccount changes only the resource boundary after explicit account-page
// consent. The existing token, scopes and automatic-execution consent stay intact.
func (s *Service) AllowAccount(ctx context.Context, user, id string) error {
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := activeUser(tx, user, true); e != nil {
			return e
		}
		var g Grant
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			First(&g, "id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?",
				id, user, time.Now()).Error; e != nil {
			return lookup(e)
		}
		return tx.Model(&g).Updates(map[string]any{"account_access": true, "canvas_id": nil}).Error
	})
}

func activeUser(tx *gorm.DB, id string, lock bool) error {
	var u auth.User
	q := tx
	if lock {
		q = q.Clauses(clause.Locking{Strength: "SHARE"})
	}
	if e := q.First(&u, "id = ? AND NOT disabled", id).Error; e != nil {
		if errors.Is(e, gorm.ErrRecordNotFound) {
			return auth.ErrUnauthorized
		}
		return e
	}
	return nil
}

func liveGrant(tx *gorm.DB, id, client string) (Grant, error) {
	var g Grant
	e := tx.Clauses(clause.Locking{Strength: "SHARE"}).
		First(&g, "id = ? AND client_id = ? AND revoked_at IS NULL AND expires_at > ?",
			id, client, time.Now()).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return g, ErrGrant
	}
	if e != nil {
		return g, e
	}
	return g, activeUser(tx, g.UserID, false)
}

func lookup(e error) error {
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return ErrNotFound
	}
	return e
}

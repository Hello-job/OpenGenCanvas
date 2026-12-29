package teams

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/scope"
)

var (
	ErrInvalid    = errors.New("invalid_team_request")
	ErrConflict   = errors.New("team_version_changed")
	ErrTarget     = errors.New("team_target_unavailable")
	ErrInvitation = errors.New("team_invitation_unavailable")
)

type Service struct{ DB *gorm.DB }
type Invitation struct {
	ID        string    `json:"id" gorm:"primaryKey"`
	TeamID    string    `json:"teamId"`
	UserID    string    `json:"userId"`
	Role      string    `json:"role"`
	Status    string    `json:"status"`
	CreatedBy string    `json:"createdBy"`
	ExpiresAt time.Time `json:"expiresAt"`
	CreatedAt time.Time `json:"createdAt"`
	TeamName  string    `json:"teamName" gorm:"->;-:migration"`
	Email     string    `json:"email" gorm:"->;-:migration"`
}

func (Invitation) TableName() string { return "team_invitations" }

type Member struct {
	scope.Member
	Email    string `json:"email"`
	Disabled bool   `json:"disabled"`
}
type Detail struct {
	Team        scope.Team      `json:"team"`
	Scope       scope.Principal `json:"scope"`
	Members     []Member        `json:"members"`
	Invitations []Invitation    `json:"invitations"`
}

func newID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	h := hex.EncodeToString(b)
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}
func ValidID(id string) bool {
	if len(id) != 36 || id[8] != '-' || id[13] != '-' || id[18] != '-' || id[23] != '-' {
		return false
	}
	_, err := hex.DecodeString(strings.ReplaceAll(id, "-", ""))
	return err == nil && id == strings.ToLower(id)
}
func validRole(role string) bool { return role == "admin" || role == "editor" || role == "viewer" }
func validName(name string) bool {
	return utf8.ValidString(name) && utf8.RuneCountInString(name) > 0 && utf8.RuneCountInString(name) <= 80 && !strings.ContainsAny(name, "\r\n\x00")
}
func audit(tx *gorm.DB, t scope.Team, actor, action, target string) error {
	return tx.Table("team_audits").Create(map[string]any{"team_id": t.ID, "actor_id": actor, "action": action, "target_id": target, "team_version": t.Version}).Error
}
func (s *Service) Create(ctx context.Context, actor, id, name string) (Detail, error) {
	name = strings.TrimSpace(name)
	if !ValidID(id) || !validName(name) {
		return Detail{}, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Serialize duplicate client IDs so an unknown response can reuse the same PUT.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 94))", id).Error; err != nil {
			return err
		}
		if _, err := scope.Resolve(tx, actor, scope.PersonalID(actor), scope.Read); err != nil {
			return err
		}
		var existing scope.Team
		err := tx.First(&existing, "id = ?", id).Error
		if err == nil {
			if existing.OwnerUserID != actor || existing.Name != name {
				return ErrConflict
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		t := scope.Team{ID: id, Name: name, OwnerUserID: actor, Version: 1}
		if err := tx.Create(&t).Error; err != nil {
			return err
		}
		if err := tx.Create(&scope.Scope{ID: scope.TeamID(id), Kind: "team", TeamID: &id}).Error; err != nil {
			return err
		}
		if err := tx.Create(&scope.Member{TeamID: id, UserID: actor, Role: "admin", Active: true, Version: 1}).Error; err != nil {
			return err
		}
		return audit(tx, t, actor, "create", actor)
	})
	if err != nil {
		return Detail{}, err
	}
	return s.Get(ctx, actor, id)
}
func (s *Service) Get(ctx context.Context, actor, id string) (Detail, error) {
	d := Detail{Members: make([]Member, 0), Invitations: make([]Invitation, 0)}
	if !ValidID(id) {
		return d, scope.ErrNotFound
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		p, err := scope.Resolve(tx, actor, scope.TeamID(id), scope.Read)
		if err != nil {
			return err
		}
		d.Scope = p
		if err := tx.First(&d.Team, "id = ?", id).Error; err != nil {
			return err
		}
		if err := tx.Table("team_members m").Select("m.*,u.email,u.disabled").Joins("JOIN users u ON u.id = m.user_id").Where("m.team_id = ? AND m.active", id).Order("m.created_at,m.user_id").Scan(&d.Members).Error; err != nil {
			return err
		}
		for i := range d.Members {
			if d.Members[i].UserID == d.Team.OwnerUserID {
				d.Members[i].Role = "owner"
			}
		}
		if p.Permissions.ManageMembers {
			return tx.Table("team_invitations i").Select("i.*,u.email,t.name AS team_name").Joins("JOIN users u ON u.id=i.user_id JOIN teams t ON t.id=i.team_id").Where("i.team_id = ? AND i.status='pending' AND i.expires_at>now()", id).Order("i.created_at,i.id").Scan(&d.Invitations).Error
		}
		return nil
	})
	return d, err
}

// All membership mutations lock the team first, including acceptance and leave.
// Resolve's SHARE lock therefore remains a transaction-wide authorization fence.
func (s *Service) mutate(ctx context.Context, actor, id string, version int64, action scope.Action, fn func(*gorm.DB, *scope.Team, scope.Principal) error) error {
	if !ValidID(id) || version < 1 {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var t scope.Team
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&t, "id=?", id).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return scope.ErrNotFound
			}
			return err
		}
		p, err := scope.Resolve(tx, actor, scope.TeamID(id), action)
		if err != nil {
			return err
		}
		if t.Version != version {
			return ErrConflict
		}
		t.Version++
		if err := fn(tx, &t, p); err != nil {
			return err
		}
		return tx.Model(&t).Select("name", "owner_user_id", "archived", "version", "updated_at").Updates(&t).Error
	})
}
func (s *Service) Update(ctx context.Context, actor, id string, version int64, name string, archived bool) error {
	name = strings.TrimSpace(name)
	if !validName(name) {
		return ErrInvalid
	}
	// An archived team's owner may restore it; all other writes stay fenced.
	return s.mutate(ctx, actor, id, version, scope.Read, func(tx *gorm.DB, t *scope.Team, p scope.Principal) error {
		if p.Role != "owner" {
			return scope.ErrForbidden
		}
		if t.Archived && archived {
			return scope.ErrArchived
		}
		t.Name, t.Archived = name, archived
		if archived {
			if err := tx.Model(&Invitation{}).Where("team_id=? AND status='pending'", id).Update("status", "revoked").Error; err != nil {
				return err
			}
		}
		return audit(tx, *t, actor, "update", id)
	})
}
func (s *Service) Invite(ctx context.Context, actor, id string, version int64, email, role string) error {
	email, err := auth.NormalizeEmail(email)
	if err != nil || !validRole(role) {
		return ErrInvalid
	}
	return s.mutate(ctx, actor, id, version, scope.ManageMembers, func(tx *gorm.DB, t *scope.Team, p scope.Principal) error {
		if role == "admin" && p.Role != "owner" {
			return scope.ErrForbidden
		}
		var user auth.User
		if err := tx.First(&user, "email=? AND disabled=false", email).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTarget
			}
			return err
		}
		var count int64
		if err := tx.Model(&scope.Member{}).Where("team_id=? AND user_id=? AND active", id, user.ID).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return ErrTarget
		}
		if err := tx.Model(&Invitation{}).Where("team_id=? AND user_id=? AND status='pending' AND expires_at<=now()", id, user.ID).Update("status", "revoked").Error; err != nil {
			return err
		}
		if err := tx.Model(&Invitation{}).Where("team_id=? AND user_id=? AND status='pending'", id, user.ID).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return ErrTarget
		}
		invitation := Invitation{ID: newID(), TeamID: id, UserID: user.ID, Role: role, Status: "pending", CreatedBy: actor, ExpiresAt: time.Now().UTC().Add(7 * 24 * time.Hour)}
		if err := tx.Create(&invitation).Error; err != nil {
			return err
		}
		return audit(tx, *t, actor, "invite", user.ID)
	})
}
func (s *Service) ChangeMember(ctx context.Context, actor, id, target, role string, version int64, remove bool) error {
	if !remove && !validRole(role) {
		return ErrInvalid
	}
	return s.mutate(ctx, actor, id, version, scope.Read, func(tx *gorm.DB, t *scope.Team, p scope.Principal) error {
		if t.Archived {
			return scope.ErrArchived
		}
		var m scope.Member
		if err := tx.First(&m, "team_id=? AND user_id=? AND active", id, target).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTarget
			}
			return err
		}
		if target == t.OwnerUserID {
			return scope.ErrForbidden
		}
		leaving := remove && actor == target
		if !leaving {
			if !p.Permissions.ManageMembers {
				return scope.ErrForbidden
			}
			if p.Role != "owner" && (m.Role == "admin" || role == "admin") {
				return scope.ErrForbidden
			}
		}
		updates := map[string]any{"version": gorm.Expr("version+1"), "updated_at": time.Now().UTC()}
		event := "change_role"
		if remove {
			updates["active"] = false
			event = "remove_member"
		} else {
			updates["role"] = role
		}
		if err := tx.Model(&m).Updates(updates).Error; err != nil {
			return err
		}
		if remove || role == "viewer" {
			if err := credits.ReclaimMemberTx(tx, actor, id, target, m.Version); err != nil {
				return err
			}
		}
		return audit(tx, *t, actor, event, target)
	})
}
func (s *Service) Transfer(ctx context.Context, actor, id, target string, version int64) error {
	return s.mutate(ctx, actor, id, version, scope.ManageTeam, func(tx *gorm.DB, t *scope.Team, p scope.Principal) error {
		if actor == target {
			return ErrInvalid
		}
		var n int64
		if err := tx.Table("team_members m").Joins("JOIN users u ON u.id=m.user_id").Where("m.team_id=? AND m.user_id=? AND m.active AND NOT u.disabled", id, target).Count(&n).Error; err != nil {
			return err
		}
		if n != 1 {
			return ErrTarget
		}
		if err := tx.Model(&scope.Member{}).Where("team_id=? AND user_id IN ?", id, []string{actor, target}).Updates(map[string]any{"role": "admin", "version": gorm.Expr("version+1"), "updated_at": time.Now().UTC()}).Error; err != nil {
			return err
		}
		t.OwnerUserID = target
		return audit(tx, *t, actor, "transfer_owner", target)
	})
}
func (s *Service) RevokeInvitation(ctx context.Context, actor, id, invite string, version int64) error {
	if !ValidID(invite) {
		return ErrInvalid
	}
	return s.mutate(ctx, actor, id, version, scope.ManageMembers, func(tx *gorm.DB, t *scope.Team, p scope.Principal) error {
		var row Invitation
		if err := tx.First(&row, "id=? AND team_id=? AND status='pending'", invite, id).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvitation
			}
			return err
		}
		if row.Role == "admin" && p.Role != "owner" {
			return scope.ErrForbidden
		}
		if err := tx.Model(&row).Update("status", "revoked").Error; err != nil {
			return err
		}
		return audit(tx, *t, actor, "revoke_invitation", row.UserID)
	})
}
func (s *Service) Inbox(ctx context.Context, actor string) ([]Invitation, error) {
	rows := make([]Invitation, 0)
	err := s.DB.WithContext(ctx).Table("team_invitations i").Select("i.*,t.name AS team_name,u.email").Joins("JOIN teams t ON t.id=i.team_id JOIN users u ON u.id=i.user_id").Where("i.user_id=? AND i.status='pending' AND i.expires_at>now() AND NOT t.archived", actor).Order("i.created_at DESC,i.id").Scan(&rows).Error
	return rows, err
}
func (s *Service) Respond(ctx context.Context, actor, id string, accept bool) error {
	if !ValidID(id) {
		return ErrInvitation
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var inv Invitation
		if err := tx.First(&inv, "id=? AND user_id=?", id, actor).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvitation
			}
			return err
		}
		var t scope.Team
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&t, "id=?", inv.TeamID).Error; err != nil {
			return err
		}
		if err := tx.First(&inv, "id=? AND user_id=?", id, actor).Error; err != nil {
			return err
		}
		if t.Archived {
			return scope.ErrArchived
		}
		if _, err := scope.Resolve(tx, actor, scope.PersonalID(actor), scope.Read); err != nil {
			return err
		}
		if inv.Status == "accepted" && accept {
			var m scope.Member
			if err := tx.First(&m, "team_id=? AND user_id=? AND active", t.ID, actor).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return ErrInvitation
				}
				return err
			}
			return nil
		}
		if inv.Status == "declined" && !accept {
			return nil
		}
		if inv.Status != "pending" || !inv.ExpiresAt.After(time.Now()) {
			return ErrInvitation
		}
		status := "declined"
		if accept {
			var m scope.Member
			err := tx.First(&m, "team_id=? AND user_id=?", t.ID, actor).Error
			if err == nil {
				if m.Active {
					return ErrTarget
				}
				if err := tx.Model(&m).Updates(map[string]any{"role": inv.Role, "active": true, "version": gorm.Expr("version+1"), "created_at": time.Now().UTC(), "updated_at": time.Now().UTC()}).Error; err != nil {
					return err
				}
			} else if errors.Is(err, gorm.ErrRecordNotFound) {
				if err := tx.Create(&scope.Member{TeamID: t.ID, UserID: actor, Role: inv.Role, Active: true, Version: 1}).Error; err != nil {
					return err
				}
			} else {
				return err
			}
			status = "accepted"
		}
		if err := tx.Model(&inv).Update("status", status).Error; err != nil {
			return err
		}
		t.Version++
		if err := audit(tx, t, actor, status, actor); err != nil {
			return err
		}
		return tx.Model(&t).Updates(map[string]any{"version": t.Version, "updated_at": time.Now().UTC()}).Error
	})
}

// Package scope resolves an explicit resource scope and its current permissions.
// Call Resolve inside the resource transaction: its team lock fences membership
// changes until the authorized read or write commits. Platform roles grant no access.
package scope

import (
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strings"
	"time"
)

var (
	ErrResourcesUnavailable = errors.New("team_resources_unavailable")
	ErrNotFound             = errors.New("scope_not_found")
	ErrForbidden            = errors.New("scope_forbidden")
	ErrArchived             = errors.New("team_archived")
)

type Scope struct {
	ID     string  `json:"id" gorm:"primaryKey"`
	Kind   string  `json:"kind"`
	UserID *string `json:"-"`
	TeamID *string `json:"teamId"`
}

func (Scope) TableName() string { return "resource_scopes" }

type Team struct {
	ID          string    `json:"id" gorm:"primaryKey"`
	Name        string    `json:"name"`
	OwnerUserID string    `json:"ownerUserId"`
	Archived    bool      `json:"archived"`
	Version     int64     `json:"version"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}
type Member struct {
	TeamID    string    `json:"-" gorm:"primaryKey"`
	UserID    string    `json:"userId" gorm:"primaryKey"`
	Role      string    `json:"role"`
	Active    bool      `json:"-"`
	Version   int64     `json:"version"`
	CreatedAt time.Time `json:"joinedAt"`
	UpdatedAt time.Time `json:"-"`
}

func (Member) TableName() string { return "team_members" }

type Action string

const (
	Read          Action = "read"
	Write         Action = "write"
	ManageMembers Action = "manage_members"
	ManageTeam    Action = "manage_team"
)

type Permissions struct {
	Read          bool `json:"read"`
	Write         bool `json:"write"`
	ManageMembers bool `json:"manageMembers"`
	ManageTeam    bool `json:"manageTeam"`
}

func PermissionsFor(role string, archived bool) Permissions {
	p := Permissions{Read: role == "owner" || role == "admin" || role == "editor" || role == "viewer"}
	if !archived {
		p.Write = role == "owner" || role == "admin" || role == "editor"
		p.ManageMembers = role == "owner" || role == "admin"
		p.ManageTeam = role == "owner"
	}
	return p
}

type Principal struct {
	Scope
	ActorID           string `json:"-"`
	Name              string `json:"name"`
	Role              string `json:"role"`
	MembershipVersion int64  `json:"membershipVersion"`
	TeamVersion       int64  `json:"teamVersion"`
	Archived          bool   `json:"archived"`
	// Canvas, media and generation consumers support this scope; other domains remain personal.
	ResourcesAvailable bool        `json:"resourcesAvailable"`
	Permissions        Permissions `json:"permissions"`
}

func PersonalID(user string) string { return "personal:" + user }
func TeamID(team string) string     { return "team:" + team }
func EnsurePersonal(tx *gorm.DB, user string) error {
	row := Scope{ID: PersonalID(user), Kind: "personal", UserID: &user}
	return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error
}
func Resolve(tx *gorm.DB, actor, id string, action Action) (Principal, error) {
	var p Principal
	if id != PersonalID(actor) && (!strings.HasPrefix(id, "team:") || !validResourceID(strings.TrimPrefix(id, "team:"))) {
		return p, ErrNotFound
	}
	var user struct{ ID string }
	if err := tx.Table("users").Clauses(clause.Locking{Strength: "SHARE"}).Where("id = ? AND disabled = false", actor).Take(&user).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return p, ErrNotFound
		}
		return p, err
	}
	if err := tx.First(&p.Scope, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return p, ErrNotFound
		}
		return p, err
	}
	p.ActorID = actor
	if p.Kind == "personal" {
		if p.UserID == nil || *p.UserID != actor {
			return Principal{}, ErrNotFound
		}
		p.Role, p.Name, p.ResourcesAvailable = "owner", "个人空间", true
		p.MembershipVersion = 1
	} else {
		var team Team
		if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&team, "id = ?", p.TeamID).Error; err != nil {
			return Principal{}, err
		}
		var member Member
		if err := tx.First(&member, "team_id = ? AND user_id = ? AND active", team.ID, actor).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return Principal{}, ErrNotFound
			}
			return Principal{}, err
		}
		p.Role = member.Role
		if team.OwnerUserID == actor {
			p.Role = "owner"
		}
		p.Name, p.Archived, p.TeamVersion, p.MembershipVersion = team.Name, team.Archived, team.Version, member.Version
		p.ResourcesAvailable = true
	}
	p.Permissions = PermissionsFor(p.Role, p.Archived)
	if p.Kind == "personal" {
		p.Permissions.ManageMembers = false
		p.Permissions.ManageTeam = false
	}
	allowed := false
	switch action {
	case Read:
		allowed = p.Permissions.Read
	case Write:
		allowed = p.Permissions.Write
	case ManageMembers:
		allowed = p.Permissions.ManageMembers
	case ManageTeam:
		allowed = p.Permissions.ManageTeam
	}
	if !allowed {
		if p.Archived {
			return Principal{}, ErrArchived
		}
		return Principal{}, ErrForbidden
	}
	if action == Write && !p.ResourcesAvailable {
		return Principal{}, ErrResourcesUnavailable
	}
	return p, nil
}
func List(tx *gorm.DB, actor string) ([]Principal, error) {
	if err := EnsurePersonal(tx, actor); err != nil {
		return nil, err
	}
	rows := make([]Scope, 0)
	if err := tx.Where("user_id = ? OR team_id IN (SELECT team_id FROM team_members WHERE user_id = ? AND active)", actor, actor).Order("id").Find(&rows).Error; err != nil {
		return nil, err
	}
	result := make([]Principal, 0, len(rows))
	for _, row := range rows {
		p, err := Resolve(tx, actor, row.ID, Read)
		if err != nil {
			return nil, err
		}
		result = append(result, p)
	}
	return result, nil
}

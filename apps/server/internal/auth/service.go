package auth

import (
	"context"
	"errors"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/scope"
)

var (
	ErrCredentials  = errors.New("invalid_credentials")
	ErrUnauthorized = errors.New("unauthorized")
	ErrForbidden    = errors.New("forbidden")
	ErrInvalid      = errors.New("invalid_input")
	ErrConflict     = errors.New("account_conflict")
	ErrUserVersion  = errors.New("account_version_conflict")
	ErrLastAdmin    = errors.New("last_admin")
	ErrLimited      = errors.New("too_many_requests")
	ErrToken        = errors.New("invalid_or_expired_token")
)

const SessionTTL = 7 * 24 * time.Hour
const TokenTTL = time.Hour

type User struct {
	ID                string    `json:"id" gorm:"primaryKey"`
	Email             string    `json:"email"`
	PasswordHash      string    `json:"-"`
	Role              string    `json:"role"`
	Disabled          bool      `json:"disabled"`
	PermissionVersion int64     `json:"version" gorm:"default:1"`
	EmailVerified     bool      `json:"emailVerified"`
	CreatedAt         time.Time `json:"createdAt"`
}

type UserUpdate struct {
	Version  int64   `json:"version"`
	Role     *string `json:"role"`
	Disabled *bool   `json:"disabled"`
}

type Session struct {
	TokenHash string `gorm:"primaryKey"`
	UserID    string
	ExpiresAt time.Time
	CreatedAt time.Time
}
type PasswordToken struct {
	TokenHash     string `gorm:"primaryKey"`
	UserID        string
	VerifiesEmail bool
	ExpiresAt     time.Time
	CreatedAt     time.Time
}
type AuthLimit struct {
	Key       string `gorm:"primaryKey"`
	Attempts  int
	ExpiresAt time.Time
}
type Mailer interface {
	SendReset(context.Context, string, string) error
}
type Service struct {
	OnCreate       func(*gorm.DB, string) error
	DB             *gorm.DB
	PublicURL      string
	AdminPublicURL string
	Mailer         Mailer
	Google         *GoogleAuth
	dummyHash      string
}

func New(db *gorm.DB, publicURL string, mailer Mailer) *Service {
	dummy, _ := HashPassword(token())
	return &Service{DB: db, PublicURL: publicURL, Mailer: mailer, dummyHash: dummy}
}
func NormalizeEmail(email string) (string, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	a, err := mail.ParseAddress(email)
	if err != nil || a.Address != email || len(email) > 254 || !strings.Contains(email, "@") {
		return "", ErrInvalid
	}
	return email, nil
}
func accountError(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23505" {
		return ErrConflict
	}
	return err
}

// All administrator membership changes share this lock, including bootstrap/recovery.
func lockAdmins(tx *gorm.DB) error {
	return tx.Exec("SELECT pg_advisory_xact_lock(?)", int64(749082352)).Error
}
func lockUser(tx *gorm.DB, id string) (User, error) {
	var u User
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&u, "id = ?", id).Error
	return u, err
}
func requireAdmin(tx *gorm.DB, actor string) error {
	var n int64
	err := tx.Model(&User{}).Where("id = ? AND role = ? AND disabled = false", actor, "admin").Count(&n).Error
	if err != nil {
		return err
	}
	if n != 1 {
		return ErrForbidden
	}
	return nil
}
func revoke(tx *gorm.DB, id string) error {
	if err := tx.Table("agent_oauth_grants").Where("user_id = ? AND revoked_at IS NULL", id).Update("revoked_at", time.Now().UTC()).Error; err != nil {
		return err
	}
	if err := tx.Where("user_id = ?", id).Delete(&Session{}).Error; err != nil {
		return err
	}
	return tx.Where("user_id = ?", id).Delete(&PasswordToken{}).Error
}
func (s *Service) InitAdmin(ctx context.Context, email, password string) error {
	email, err := NormalizeEmail(email)
	if err != nil {
		return err
	}
	hash, err := HashPassword(password)
	if err != nil {
		return ErrInvalid
	}
	return accountError(s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockAdmins(tx); err != nil {
			return err
		}
		var n int64
		if err := tx.Model(&User{}).Where("role = ?", "admin").Count(&n).Error; err != nil {
			return err
		}
		if n != 0 {
			return ErrConflict
		}
		u := User{ID: token(), Email: email, PasswordHash: hash, Role: "admin"}
		if err := tx.Create(&u).Error; err != nil {
			return err
		}
		return scope.EnsurePersonal(tx, u.ID)
	}))
}
func (s *Service) RecoverAdmin(ctx context.Context, email, password string) error {
	email, err := NormalizeEmail(email)
	if err != nil {
		return err
	}
	hash, err := HashPassword(password)
	if err != nil {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockAdmins(tx); err != nil {
			return err
		}
		var u User
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("email = ? AND role = ?", email, "admin").First(&u).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrInvalid
			}
			return err
		}
		changes := map[string]any{"password_hash": hash}
		if u.Disabled {
			changes["disabled"] = false
			changes["permission_version"] = u.PermissionVersion + 1
		}
		if err := tx.Model(&u).Updates(changes).Error; err != nil {
			return err
		}
		return revoke(tx, u.ID)
	})
}

// Limits are shared by all API replicas; expired rows are pruned on successful login.
func (s *Service) Limit(ctx context.Context, key string, max int, window time.Duration) error {
	now := time.Now().UTC()
	row := AuthLimit{Key: digest(key), Attempts: 1, ExpiresAt: now.Add(window)}
	err := s.DB.WithContext(ctx).Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "key"}}, DoUpdates: clause.Assignments(map[string]any{
		"attempts":   gorm.Expr("CASE WHEN auth_limits.expires_at <= ? THEN 1 ELSE auth_limits.attempts + 1 END", now),
		"expires_at": gorm.Expr("CASE WHEN auth_limits.expires_at <= ? THEN ? ELSE auth_limits.expires_at END", now, row.ExpiresAt),
	})}, clause.Returning{}).Create(&row).Error
	if err != nil {
		return err
	}
	if row.Attempts > max {
		return ErrLimited
	}
	return nil
}
func (s *Service) Login(ctx context.Context, email, password string) (User, string, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	var u User
	err := s.DB.WithContext(ctx).Where("email = ?", email).First(&u).Error
	hash := u.PasswordHash
	if errors.Is(err, gorm.ErrRecordNotFound) {
		hash = s.dummyHash
	} else if err != nil {
		return User{}, "", err
	}
	valid := verifyPassword(password, hash)
	if !valid || u.ID == "" || u.Disabled {
		return User{}, "", ErrCredentials
	}
	raw := token()
	// Recheck under row lock so a concurrent reset/disable cannot mint a stale session.
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		current, e := lockUser(tx, u.ID)
		if e != nil {
			return e
		}
		if current.Disabled || current.PasswordHash != hash {
			return ErrCredentials
		}
		u = current
		return tx.Create(&Session{TokenHash: digest(raw), UserID: u.ID, ExpiresAt: time.Now().Add(SessionTTL)}).Error
	})
	if err != nil {
		return User{}, "", err
	}
	_ = s.DB.WithContext(ctx).Where("expires_at < ?", time.Now()).Delete(&Session{}).Error
	_ = s.DB.WithContext(ctx).Where("expires_at < ?", time.Now()).Delete(&PasswordToken{}).Error
	_ = s.DB.WithContext(ctx).Where("expires_at < ?", time.Now()).Delete(&AuthLimit{}).Error
	return u, raw, nil
}
func (s *Service) Authenticate(ctx context.Context, raw string) (User, error) {
	if len(raw) != 43 {
		return User{}, ErrUnauthorized
	}
	var u User
	err := s.DB.WithContext(ctx).Table("users").Select("users.*").Joins("JOIN sessions ON sessions.user_id = users.id").Where("sessions.token_hash = ? AND sessions.expires_at > ? AND users.disabled = false", digest(raw), time.Now()).Take(&u).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return User{}, ErrUnauthorized
	}
	return u, err
}
func (s *Service) Logout(ctx context.Context, raw string) error {
	return s.DB.WithContext(ctx).Where("token_hash = ?", digest(raw)).Delete(&Session{}).Error
}
func (s *Service) ChangePassword(ctx context.Context, id, old, password string) error {
	var u User
	if err := s.DB.WithContext(ctx).First(&u, "id = ?", id).Error; err != nil {
		return err
	}
	if !verifyPassword(old, u.PasswordHash) {
		return ErrCredentials
	}
	hash, err := HashPassword(password)
	if err != nil {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		current, err := lockUser(tx, id)
		if err != nil {
			return err
		}
		if current.Disabled || current.PasswordHash != u.PasswordHash {
			return ErrUnauthorized
		}
		if err := tx.Model(&current).Update("password_hash", hash).Error; err != nil {
			return err
		}
		return revoke(tx, id)
	})
}
func issueToken(tx *gorm.DB, u User, verified bool) (string, error) {
	if err := tx.Where("user_id = ?", u.ID).Delete(&PasswordToken{}).Error; err != nil {
		return "", err
	}
	raw := token()
	return raw, tx.Create(&PasswordToken{TokenHash: digest(raw), UserID: u.ID, VerifiesEmail: verified, ExpiresAt: time.Now().Add(TokenTTL)}).Error
}
func (s *Service) ResetURL(raw string) string { return s.PublicURL + "/reset-password#token=" + raw }
func (s *Service) CreateUser(ctx context.Context, actor, email string) (User, string, error) {
	email, err := NormalizeEmail(email)
	if err != nil {
		return User{}, "", err
	}
	hash, _ := HashPassword(token())
	u := User{ID: token(), Email: email, PasswordHash: hash, Role: "user"}
	var raw string
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockAdmins(tx); err != nil {
			return err
		}
		if err := requireAdmin(tx, actor); err != nil {
			return err
		}
		if err := tx.Create(&u).Error; err != nil {
			return err
		}
		if err := scope.EnsurePersonal(tx, u.ID); err != nil {
			return err
		}
		if s.OnCreate != nil {
			if err := s.OnCreate(tx, u.ID); err != nil {
				return err
			}
		}
		raw, err = issueToken(tx, u, false)
		return err
	})
	return u, s.ResetURL(raw), accountError(err)
}
func (s *Service) ListUsers(ctx context.Context, offset int) ([]User, error) {
	users := make([]User, 0)
	err := s.DB.WithContext(ctx).Order("created_at DESC, id").Limit(50).Offset(offset).Find(&users).Error
	return users, err
}
func (s *Service) UpdateUser(ctx context.Context, actor, id string, update UserUpdate) error {
	if update.Version < 1 || (update.Role == nil && update.Disabled == nil) {
		return ErrInvalid
	}
	if update.Role != nil && *update.Role != "admin" && *update.Role != "user" {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockAdmins(tx); err != nil {
			return err
		}
		if err := requireAdmin(tx, actor); err != nil {
			return err
		}
		u, err := lockUser(tx, id)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrInvalid
		}
		if err != nil {
			return err
		}
		if u.PermissionVersion != update.Version {
			return ErrUserVersion
		}
		return updateUserPermissions(tx, u, update)
	})
}

func updateUserPermissions(tx *gorm.DB, u User, update UserUpdate) error {
	role, disabled := u.Role, u.Disabled
	changes := map[string]any{}
	if update.Role != nil && *update.Role != role {
		role = *update.Role
		changes["role"] = role
	}
	if update.Disabled != nil && *update.Disabled != disabled {
		disabled = *update.Disabled
		changes["disabled"] = disabled
	}
	if len(changes) == 0 {
		return nil
	}
	if u.Role == "admin" && !u.Disabled && (role != "admin" || disabled) {
		var n int64
		if err := tx.Model(&User{}).Where("role = ? AND disabled = false", "admin").Count(&n).Error; err != nil {
			return err
		}
		if n <= 1 {
			return ErrLastAdmin
		}
	}
	changes["permission_version"] = u.PermissionVersion + 1
	if err := tx.Model(&u).Updates(changes).Error; err != nil {
		return err
	}
	return revoke(tx, u.ID)
}

func (s *Service) AdminReset(ctx context.Context, actor, id string) (string, error) {
	var raw string
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockAdmins(tx); err != nil {
			return err
		}
		if err := requireAdmin(tx, actor); err != nil {
			return err
		}
		u, err := lockUser(tx, id)
		if err != nil {
			return ErrInvalid
		}
		if u.Disabled {
			return ErrInvalid
		}
		// Administrator recovery is reserved for the deployment CLI or the account owner.
		if u.Role == "admin" {
			return ErrForbidden
		}
		if err := revoke(tx, id); err != nil {
			return err
		}
		if err := scope.EnsurePersonal(tx, u.ID); err != nil {
			return err
		}
		raw, err = issueToken(tx, u, false)
		return err
	})
	return s.ResetURL(raw), err
}
func (s *Service) ForgotPassword(ctx context.Context, email string) error {
	if s.Mailer == nil {
		return nil
	}
	email, err := NormalizeEmail(email)
	if err != nil {
		return nil
	}
	var raw string
	var u User
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("email = ? AND disabled = false", email).First(&u).Error; err != nil {
			return err
		}
		raw, err = issueToken(tx, u, true)
		return err
	})
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	// The handler never exposes delivery/account existence to the caller.
	return s.Mailer.SendReset(ctx, u.Email, s.ResetURL(raw))
}
func (s *Service) ResetPassword(ctx context.Context, raw, password string) error {
	if len(raw) != 43 {
		return ErrToken
	}
	hash, err := HashPassword(password)
	if err != nil {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var p PasswordToken
		// Lock user before token, in the same order as issue/revoke paths.
		if err := tx.First(&p, "token_hash = ? AND expires_at > ?", digest(raw), time.Now()).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrToken
			}
			return err
		}
		u, err := lockUser(tx, p.UserID)
		if err != nil {
			return err
		}
		if u.Disabled {
			return ErrToken
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&p, "token_hash = ? AND expires_at > ?", digest(raw), time.Now()).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrToken
			}
			return err
		}
		changes := map[string]any{"password_hash": hash}
		if p.VerifiesEmail {
			changes["email_verified"] = true
		}
		if err := tx.Model(&u).Updates(changes).Error; err != nil {
			return err
		}
		return revoke(tx, u.ID)
	})
}

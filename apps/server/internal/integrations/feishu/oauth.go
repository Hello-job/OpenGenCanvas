package feishu

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"net/url"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/platform"
)

type oauthRequest struct {
	StateHash         string `gorm:"primaryKey"`
	UserID            string
	SessionHash       string
	AppID             string
	ConnectionVersion int64
	Verifier          string
	ExpiresAt         time.Time
	CreatedAt         time.Time
}

func (oauthRequest) TableName() string { return "feishu_oauth_requests" }

func (s *Service) Authorize(ctx context.Context, user, session string) (string, error) {
	if s.cipher == nil || s.config.AppID == "" || s.config.AppSecret == "" {
		return "", ErrUnavailable
	}
	state, err := randomToken()
	if err != nil {
		return "", err
	}
	verifier, err := randomToken()
	if err != nil {
		return "", err
	}
	sealed, err := s.seal(verifier, state)
	if err != nil {
		return "", err
	}
	requested := ""
	err = s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := activeSession(tx, user, digest(session)); e != nil {
			return e
		}
		row := newConnection(user)
		row.AppID = s.config.AppID
		if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; e != nil {
			return e
		}
		if e := tx.Model(&row).Where("user_id = ?", user).
			Update("version", gorm.Expr("version + 1")).Error; e != nil {
			return e
		}
		if e := tx.First(&row, "user_id = ?", user).Error; e != nil {
			return e
		}
		requested = strings.Join(row.SelectedUserScopes, " ")
		if requested == "" {
			return ErrInvalid
		}
		if e := tx.Where("user_id = ? OR expires_at < ?", user, time.Now()).Delete(&oauthRequest{}).Error; e != nil {
			return e
		}
		return tx.Create(&oauthRequest{StateHash: digest(state), UserID: user, SessionHash: digest(session),
			AppID: s.config.AppID, ConnectionVersion: row.Version, Verifier: sealed,
			ExpiresAt: time.Now().Add(10 * time.Minute)}).Error
	})
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256([]byte(verifier))
	params := url.Values{"client_id": {s.config.AppID}, "response_type": {"code"},
		"redirect_uri": {s.config.PublicURL + CallbackPath}, "scope": {requested}, "state": {state},
		"code_challenge_method": {"S256"}, "code_challenge": {base64.RawURLEncoding.EncodeToString(hash[:])}}
	return authorizeEndpoint + "?" + params.Encode(), nil
}

// consume binds a single-use state to the same signed-in browser session.
func (s *Service) consume(ctx context.Context, user, session, state string) (oauthRequest, error) {
	var row oauthRequest
	if s.cipher == nil {
		return row, ErrUnavailable
	}
	if len(state) != 43 {
		return row, ErrInvalid
	}
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := activeSession(tx, user, digest(session)); e != nil {
			return e
		}
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row,
			"state_hash = ? AND user_id = ? AND session_hash = ? AND expires_at > ? AND app_id = ?",
			digest(state), user, digest(session), time.Now(), s.config.AppID).Error; e != nil {
			return ErrInvalid
		}
		return tx.Delete(&row).Error
	})
	return row, err
}

func (s *Service) Complete(ctx context.Context, user, session, state, code, denied string) error {
	pending, err := s.consume(ctx, user, session, state)
	if err != nil {
		return err
	}
	if denied != "" || code == "" || len(code) > 4096 {
		return ErrAuthorization
	}
	var verifier string
	if err := s.open(pending.Verifier, state, &verifier); err != nil {
		return err
	}
	token, err := s.exchange(ctx, "authorization_code", code, verifier)
	if err != nil {
		return err
	}
	if !hasScopes(token.Scope) {
		return ErrPermission
	}
	name, openID, err := s.identity(ctx, token.AccessToken)
	if err != nil {
		return err
	}
	credentials, err := s.seal(token, user)
	if err != nil {
		return err
	}
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if e := activeSession(tx, user, digest(session)); e != nil {
			return e
		}
		result := tx.Model(&connection{}).Where("user_id = ? AND version = ?", user, pending.ConnectionVersion).
			Updates(map[string]any{"app_id": s.config.AppID, "status": "connected", "credentials": credentials,
				"grant_generation": gorm.Expr("grant_generation + 1"),
				"open_id":          openID, "display_name": name, "scopes": token.Scope,
				"expires_at": time.Now().Add(time.Duration(token.ExpiresIn) * time.Second),
				"version":    gorm.Expr("version + 1"), "updated_at": time.Now()})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrConflict
		}
		return nil
	})
}

func (s *Service) identity(ctx context.Context, token string) (string, string, error) {
	var result struct {
		Code int `json:"code"`
		Data struct {
			OpenID string `json:"open_id"`
			Name   string `json:"name"`
		} `json:"data"`
	}
	if err := s.request(ctx, http.MethodGet,
		apiOrigin+"/open-apis/authen/v1/user_info", token, nil, &result); err != nil {
		return "", "", err
	}
	if err := providerError(result.Code); err != nil {
		return "", "", err
	}
	if result.Data.OpenID == "" || len(result.Data.Name) > 512 {
		return "", "", ErrProvider
	}
	return result.Data.Name, result.Data.OpenID, nil
}

func hasScopes(scopes string) bool {
	// Token validity/identity are verified separately; business scopes are checked per tool.
	return containsScopes(scopes, "offline_access")
}

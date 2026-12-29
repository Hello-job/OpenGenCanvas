package auth

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"time"

	"google.golang.org/api/idtoken"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrGoogleDisabled    = errors.New("google_not_configured")
	ErrGoogleToken       = errors.New("google_invalid_credential")
	ErrGoogleChallenge   = errors.New("google_challenge_expired")
	ErrGoogleUnlinked    = errors.New("google_account_not_linked")
	ErrGoogleConflict    = errors.New("google_binding_conflict")
	ErrGoogleUnavailable = errors.New("google_unavailable")
	googleClientPattern  = regexp.MustCompile(`^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$`)
)

const GoogleChallengeTTL = 5 * time.Minute

type GoogleAuth struct {
	ClientID  string
	validator *idtoken.Validator
}

type GoogleIdentity struct {
	Subject   string `gorm:"primaryKey"`
	UserID    string
	Email     string
	CreatedAt time.Time
}

type GoogleAuthChallenge struct {
	TokenHash   string `gorm:"primaryKey"`
	NonceHash   string
	Intent      string
	UserID      *string
	SessionHash *string
	ExpiresAt   time.Time
}

type GoogleLink struct {
	Configured bool   `json:"configured"`
	Email      string `json:"email,omitempty"`
}

func ValidGoogleClientID(value string) bool {
	return value == "" || len(value) <= 256 && googleClientPattern.MatchString(value)
}

func (s *Service) ConfigureGoogle(clientID string) error {
	if !ValidGoogleClientID(clientID) {
		return ErrInvalid
	}
	if clientID == "" {
		s.Google = nil
		return nil
	}
	client := &http.Client{Timeout: 8 * time.Second}
	v, err := idtoken.NewValidator(context.Background(), idtoken.WithHTTPClient(client))
	if err != nil {
		return ErrGoogleUnavailable
	}
	s.Google = &GoogleAuth{ClientID: clientID, validator: v}
	return nil
}

func (s *Service) GoogleClientID() string {
	if s.Google == nil {
		return ""
	}
	return s.Google.ClientID
}

func (s *Service) GoogleLink(ctx context.Context, userID string) (GoogleLink, error) {
	result := GoogleLink{Configured: s.Google != nil}
	var identity GoogleIdentity
	err := s.DB.WithContext(ctx).Where("user_id = ?", userID).Take(&identity).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return result, nil
	}
	result.Email = identity.Email
	return result, err
}

func requireSession(tx *gorm.DB, userID, raw string) error {
	if len(raw) != 43 {
		return ErrUnauthorized
	}
	var session Session
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("token_hash = ? AND user_id = ? AND expires_at > ?", digest(raw), userID, time.Now()).
		Take(&session).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrUnauthorized
	}
	return err
}

func (s *Service) BeginGoogle(ctx context.Context, intent, userID, session, previous string) (string, string, error) {
	if s.Google == nil {
		return "", "", ErrGoogleDisabled
	}
	if intent != "login" && intent != "bind" {
		return "", "", ErrInvalid
	}
	raw := token()
	nonce := googleNonce(raw)
	challenge := GoogleAuthChallenge{
		TokenHash: digest(raw), NonceHash: digest(nonce), Intent: intent,
		ExpiresAt: time.Now().Add(GoogleChallengeTTL),
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if intent == "bind" {
			if err := authorizeGoogleBinding(tx, userID, session); err != nil {
				return err
			}
			hash := digest(session)
			challenge.UserID, challenge.SessionHash = &userID, &hash
		}
		if reusable, err := reusableGoogleChallenge(tx, challenge, previous); err != nil {
			return err
		} else if reusable {
			raw, nonce = previous, googleNonce(previous)
			return nil
		}
		if len(previous) == 43 {
			if err := tx.Where("token_hash = ?", digest(previous)).Delete(&GoogleAuthChallenge{}).Error; err != nil {
				return err
			}
		}
		if err := tx.Where("expires_at <= ?", time.Now()).Delete(&GoogleAuthChallenge{}).Error; err != nil {
			return err
		}
		return tx.Create(&challenge).Error
	})
	return nonce, raw, err
}

func authorizeGoogleBinding(tx *gorm.DB, userID, session string) error {
	u, err := lockUser(tx, userID)
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	if err != nil || u.Disabled {
		return ErrUnauthorized
	}
	return requireSession(tx, userID, session)
}

// Deriving the public nonce lets tabs reuse a pending browser challenge without
// storing either the browser cookie or the nonce in plaintext.
func googleNonce(raw string) string {
	hash := sha256.Sum256([]byte("opengencanvas.google.nonce:" + raw))
	return base64.RawURLEncoding.EncodeToString(hash[:])
}

func reusableGoogleChallenge(tx *gorm.DB, requested GoogleAuthChallenge, previous string) (bool, error) {
	if len(previous) != 43 {
		return false, nil
	}
	var existing GoogleAuthChallenge
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("token_hash = ? AND expires_at > ?", digest(previous), time.Now()).Take(&existing).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	same := existing.Intent == requested.Intent && existing.NonceHash == digest(googleNonce(previous))
	if requested.Intent == "bind" {
		same = same && existing.UserID != nil && *existing.UserID == *requested.UserID &&
			existing.SessionHash != nil && *existing.SessionHash == *requested.SessionHash
	}
	return same, nil
}

func (s *Service) validateGoogle(
	ctx context.Context, intent, userID, session, raw, credential string,
) (GoogleAuthChallenge, *idtoken.Payload, error) {
	var challenge GoogleAuthChallenge
	if s.Google == nil {
		return challenge, nil, ErrGoogleDisabled
	}
	if len(raw) != 43 || len(credential) == 0 || len(credential) > 16384 {
		return challenge, nil, ErrGoogleChallenge
	}
	err := s.DB.WithContext(ctx).
		Where("token_hash = ? AND expires_at > ? AND intent = ?", digest(raw), time.Now(), intent).
		Take(&challenge).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return challenge, nil, ErrGoogleChallenge
	}
	if err != nil {
		return challenge, nil, err
	}
	if intent == "bind" && (challenge.UserID == nil || *challenge.UserID != userID ||
		challenge.SessionHash == nil || *challenge.SessionHash != digest(session)) {
		return challenge, nil, ErrForbidden
	}
	payload, err := s.Google.validator.Validate(ctx, credential, s.Google.ClientID)
	if err != nil {
		var network *url.Error
		if errors.As(err, &network) || errors.Is(err, context.DeadlineExceeded) {
			return challenge, nil, ErrGoogleUnavailable
		}
		return challenge, nil, ErrGoogleToken
	}
	if !validGoogleClaims(payload, challenge.NonceHash) {
		return challenge, nil, ErrGoogleToken
	}
	return challenge, payload, nil
}

func validGoogleClaims(payload *idtoken.Payload, nonceHash string) bool {
	nonce, ok := payload.Claims["nonce"].(string)
	verified, _ := payload.Claims["email_verified"].(bool)
	email, _ := payload.Claims["email"].(string)
	_, emailError := NormalizeEmail(email)
	issuer := payload.Issuer == "https://accounts.google.com" || payload.Issuer == "accounts.google.com"
	return ok && len(nonce) == 43 &&
		subtle.ConstantTimeCompare([]byte(digest(nonce)), []byte(nonceHash)) == 1 &&
		verified && emailError == nil && payload.Subject != "" && len(payload.Subject) <= 255 &&
		issuer && payload.Expires > time.Now().Unix() && payload.IssuedAt <= time.Now().Add(time.Minute).Unix()
}

func consumeGoogle(tx *gorm.DB, challenge GoogleAuthChallenge) error {
	result := tx.Where("token_hash = ? AND expires_at > ?", challenge.TokenHash, time.Now()).
		Delete(&GoogleAuthChallenge{})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrGoogleChallenge
	}
	return nil
}

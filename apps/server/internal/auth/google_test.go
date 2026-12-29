package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"google.golang.org/api/idtoken"
	"opengencanvas.local/server/internal/database"
)

const testGoogleClient = "123456789-test-client.apps.googleusercontent.com"

type googleKeysTransport struct{ body string }

func (g googleKeysTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Host != "www.googleapis.com" {
		return nil, errors.New("unexpected signing-key host")
	}
	return &http.Response{
		StatusCode: 200, Header: http.Header{"Cache-Control": {"max-age=3600"}},
		Body: io.NopCloser(strings.NewReader(g.body)), Request: r,
	}, nil
}

func TestGoogleClientConfiguration(t *testing.T) {
	for _, value := range []string{"", testGoogleClient} {
		if !ValidGoogleClientID(value) {
			t.Fatal("valid client rejected")
		}
	}
	invalid := []string{"truncated.", "https://example.com", "abc.apps.googleusercontent.com", testGoogleClient + "\n"}
	for _, value := range invalid {
		if ValidGoogleClientID(value) {
			t.Fatal("invalid client accepted")
		}
	}
}

func googleFixture(t *testing.T) (*Service, func(string, string, map[string]any) string) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated auth database required")
	}
	db, err := database.Open(t.Context(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if err := database.Migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	jwk, err := json.Marshal(map[string]any{"keys": []map[string]string{{
		"kty": "RSA", "kid": "fixture", "alg": "RS256",
		"n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()), "e": "AQAB",
	}}})
	if err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Transport: googleKeysTransport{body: string(jwk)}}
	validator, err := idtoken.NewValidator(context.Background(), idtoken.WithHTTPClient(client))
	if err != nil {
		t.Fatal(err)
	}
	s := New(db.ORM, "http://localhost:3032", nil)
	s.Google = &GoogleAuth{ClientID: testGoogleClient, validator: validator}
	sign := func(nonce, subject string, overrides map[string]any) string {
		t.Helper()
		claims := map[string]any{
			"iss": "https://accounts.google.com", "aud": testGoogleClient, "sub": subject,
			"exp": time.Now().Add(time.Hour).Unix(), "iat": time.Now().Unix(), "nonce": nonce,
			"email": "google@example.test", "email_verified": true,
		}
		for k, v := range overrides {
			claims[k] = v
		}
		payload, err := json.Marshal(claims)
		if err != nil {
			t.Fatal(err)
		}
		header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","kid":"fixture"}`))
		unsigned := header + "." + base64.RawURLEncoding.EncodeToString(payload)
		digest := sha256.Sum256([]byte(unsigned))
		signature, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
		if err != nil {
			t.Fatal(err)
		}
		return unsigned + "." + base64.RawURLEncoding.EncodeToString(signature)
	}
	return s, sign
}

func TestGoogleIntegration(t *testing.T) {
	s, sign := googleFixture(t)
	ctx := t.Context()
	password := "Google integration password 123!"
	newUser := func(email string) (User, string) {
		t.Helper()
		hash, err := HashPassword(password)
		if err != nil {
			t.Fatal(err)
		}
		u := User{ID: token(), Email: email, PasswordHash: hash, Role: "user"}
		if err := s.DB.Create(&u).Error; err != nil {
			t.Fatal(err)
		}
		_, session, err := s.Login(ctx, email, password)
		if err != nil {
			t.Fatal(err)
		}
		return u, session
	}
	owner, ownerSession := newUser("google@example.test")
	other, otherSession := newUser("other-google@example.test")
	begin := func(intent, userID, session string) (string, string) {
		t.Helper()
		nonce, raw, err := s.BeginGoogle(ctx, intent, userID, session, "")
		if err != nil {
			t.Fatal(err)
		}
		return nonce, raw
	}
	t.Run("tabs reuse a pending challenge without extending its lifetime", func(t *testing.T) {
		nonce, raw := begin("login", "", "")
		var before GoogleAuthChallenge
		if err := s.DB.First(&before, "token_hash = ?", digest(raw)).Error; err != nil {
			t.Fatal(err)
		}
		for range 2 {
			nextNonce, nextRaw, err := s.BeginGoogle(ctx, "login", "", "", raw)
			if err != nil || nextNonce != nonce || nextRaw != raw {
				t.Fatal("another tab replaced the pending challenge", err)
			}
		}
		var after GoogleAuthChallenge
		if err := s.DB.First(&after, "token_hash = ?", digest(raw)).Error; err != nil {
			t.Fatal(err)
		}
		if !after.ExpiresAt.Equal(before.ExpiresAt) || after.NonceHash == nonce {
			t.Fatal("challenge expiry changed or nonce stored in plaintext")
		}
		_, replacement, err := s.BeginGoogle(ctx, "bind", owner.ID, ownerSession, raw)
		if err != nil || replacement == raw {
			t.Fatal("different intent reused the login challenge", err)
		}
	})
	t.Run("same email does not create or merge an account", func(t *testing.T) {
		nonce, raw := begin("login", "", "")
		_, _, err := s.LoginGoogle(ctx, raw, sign(nonce, "google-subject", nil))
		if !errors.Is(err, ErrGoogleUnlinked) {
			t.Fatal("unlinked subject accepted", err)
		}
		var count int64
		s.DB.Model(&User{}).Count(&count)
		if count != 2 {
			t.Fatal("login provisioned an account")
		}
	})
	t.Run("rejects invalid claims and wrong session without writes", func(t *testing.T) {
		for _, overrides := range []map[string]any{
			{"aud": "wrong-client"}, {"iss": "https://attacker.invalid"},
			{"exp": time.Now().Add(-time.Minute).Unix()}, {"nonce": token()},
			{"email_verified": false}, {"sub": ""}, {"iat": time.Now().Add(time.Hour).Unix()},
		} {
			nonce, raw := begin("bind", owner.ID, ownerSession)
			_, err := s.LinkGoogle(ctx, owner.ID, ownerSession, raw, sign(nonce, "google-subject", overrides))
			if !errors.Is(err, ErrGoogleToken) {
				t.Fatal("invalid claims accepted", err)
			}
		}
		nonce, raw := begin("bind", owner.ID, ownerSession)
		_, err := s.LinkGoogle(ctx, other.ID, otherSession, raw, sign(nonce, "google-subject", nil))
		if !errors.Is(err, ErrForbidden) {
			t.Fatal("cross-account binding", err)
		}
		var count int64
		s.DB.Model(&GoogleIdentity{}).Count(&count)
		if count != 0 {
			t.Fatal("rejected credentials wrote an identity")
		}
	})
	t.Run("rejects tampered signatures and a revoked binding session", func(t *testing.T) {
		nonce, raw := begin("bind", owner.ID, ownerSession)
		parts := strings.Split(sign(nonce, "google-subject", nil), ".")
		parts[2] = base64.RawURLEncoding.EncodeToString(make([]byte, 256))
		_, err := s.LinkGoogle(ctx, owner.ID, ownerSession, raw, strings.Join(parts, "."))
		if !errors.Is(err, ErrGoogleToken) {
			t.Fatal("tampered signature accepted", err)
		}
		_, stale, err := s.Login(ctx, owner.Email, password)
		if err != nil {
			t.Fatal(err)
		}
		nonce, raw = begin("bind", owner.ID, stale)
		if err := s.Logout(ctx, stale); err != nil {
			t.Fatal(err)
		}
		_, err = s.LinkGoogle(ctx, owner.ID, stale, raw, sign(nonce, "google-subject", nil))
		if !errors.Is(err, ErrUnauthorized) {
			t.Fatal("revoked session bound identity", err)
		}
	})
	t.Run("binds once and stores only identity metadata and hashes", func(t *testing.T) {
		nonce, raw := begin("bind", owner.ID, ownerSession)
		credential := sign(nonce, "google-subject", nil)
		link, err := s.LinkGoogle(ctx, owner.ID, ownerSession, raw, credential)
		if err != nil || link.Email != "google@example.test" {
			t.Fatal("binding failed", err)
		}
		if _, err := s.LinkGoogle(ctx, owner.ID, ownerSession, raw, credential); !errors.Is(err, ErrGoogleChallenge) {
			t.Fatal("binding nonce replay accepted", err)
		}
		var identities []GoogleIdentity
		if err := s.DB.Find(&identities).Error; err != nil {
			t.Fatal(err)
		}
		bytes, _ := json.Marshal(identities)
		if strings.Contains(string(bytes), credential) || strings.Contains(string(bytes), nonce) {
			t.Fatal("credential stored")
		}
	})
	t.Run("duplicate ownership is rejected atomically", func(t *testing.T) {
		nonce, raw := begin("bind", other.ID, otherSession)
		_, err := s.LinkGoogle(ctx, other.ID, otherSession, raw, sign(nonce, "google-subject", nil))
		if !errors.Is(err, ErrGoogleConflict) {
			t.Fatal("identity reassigned", err)
		}
		var challenge GoogleAuthChallenge
		if err := s.DB.First(&challenge, "token_hash = ?", digest(raw)).Error; err != nil {
			t.Fatal("failed bind consumed nonce", err)
		}
	})
	t.Run("concurrent nonce replay mints one local session", func(t *testing.T) {
		nonce, raw := begin("login", "", "")
		credential := sign(nonce, "google-subject", nil)
		var wg sync.WaitGroup
		results := make(chan error, 2)
		for range 2 {
			wg.Add(1)
			go func() { defer wg.Done(); _, _, err := s.LoginGoogle(ctx, raw, credential); results <- err }()
		}
		wg.Wait()
		close(results)
		success := 0
		for err := range results {
			if err == nil {
				success++
			} else if !errors.Is(err, ErrGoogleChallenge) {
				t.Fatal(err)
			}
		}
		if success != 1 {
			t.Fatal("replayed nonce created multiple sessions")
		}
	})
	t.Run("disabled users and expired challenges cannot sign in", func(t *testing.T) {
		nonce, raw := begin("login", "", "")
		s.DB.Model(&owner).Update("disabled", true)
		_, _, err := s.LoginGoogle(ctx, raw, sign(nonce, "google-subject", nil))
		if !errors.Is(err, ErrCredentials) {
			t.Fatal("disabled account signed in", err)
		}
		s.DB.Model(&owner).Update("disabled", false)
		s.DB.Model(&GoogleAuthChallenge{}).Where("token_hash = ?", digest(raw)).
			Update("expires_at", time.Now().Add(-time.Minute))
		_, _, err = s.LoginGoogle(ctx, raw, sign(nonce, "google-subject", nil))
		if !errors.Is(err, ErrGoogleChallenge) {
			t.Fatal("expired challenge accepted", err)
		}
	})
	t.Run("session write failure rolls back nonce consumption", func(t *testing.T) {
		ddl := `CREATE FUNCTION google_deny_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'test write failure'; END $$;
CREATE TRIGGER google_deny_session BEFORE INSERT ON sessions
FOR EACH ROW EXECUTE FUNCTION google_deny_session()`
		if err := s.DB.Exec(ddl).Error; err != nil {
			t.Fatal(err)
		}
		nonce, raw := begin("login", "", "")
		_, _, err := s.LoginGoogle(ctx, raw, sign(nonce, "google-subject", nil))
		if err == nil {
			t.Fatal("failed write reported success")
		}
		var challenge GoogleAuthChallenge
		if err := s.DB.First(&challenge, "token_hash = ?", digest(raw)).Error; err != nil {
			t.Fatal("nonce not rolled back", err)
		}
		drop := "DROP TRIGGER google_deny_session ON sessions; DROP FUNCTION google_deny_session()"
		if err := s.DB.Exec(drop).Error; err != nil {
			t.Fatal(err)
		}
	})
	t.Run("failed session revocation rolls back unlinking", func(t *testing.T) {
		ddl := `CREATE FUNCTION google_deny_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'test revoke failure'; END $$;
CREATE TRIGGER google_deny_revoke BEFORE DELETE ON sessions
FOR EACH ROW EXECUTE FUNCTION google_deny_revoke()`
		if err := s.DB.Exec(ddl).Error; err != nil {
			t.Fatal(err)
		}
		drop := "DROP TRIGGER google_deny_revoke ON sessions; DROP FUNCTION google_deny_revoke()"
		defer func() {
			if err := s.DB.Exec(drop).Error; err != nil {
				t.Error(err)
			}
		}()
		if err := s.UnlinkGoogle(ctx, owner.ID, ownerSession); err == nil {
			t.Fatal("unlink ignored revoke failure")
		}
		link, err := s.GoogleLink(ctx, owner.ID)
		if err != nil || link.Email == "" {
			t.Fatal("failed unlink lost identity", err)
		}
		if _, err := s.Authenticate(ctx, ownerSession); err != nil {
			t.Fatal("failed unlink lost session", err)
		}
	})
	t.Run("unlink revokes issued sessions and preserves password sign-in", func(t *testing.T) {
		nonce, raw := begin("login", "", "")
		user, googleSession, err := s.LoginGoogle(ctx, raw, sign(nonce, "google-subject", nil))
		if err != nil || user.ID != owner.ID || user.Role != "user" {
			t.Fatal("wrong local identity", err)
		}
		if err := s.UnlinkGoogle(ctx, owner.ID, ownerSession); err != nil {
			t.Fatal(err)
		}
		for _, session := range []string{ownerSession, googleSession} {
			if _, err := s.Authenticate(ctx, session); !errors.Is(err, ErrUnauthorized) {
				t.Fatal("unlinked session survived", err)
			}
		}
		if _, _, err := s.Login(ctx, owner.Email, password); err != nil {
			t.Fatal("password sign-in broken", err)
		}
	})
}

package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const oauthPath = "/api/v1/oauth/"

func (c *client) login(ctx context.Context, readOnly bool, stderr io.Writer) error {
	path, e := c.credentialPath()
	if e != nil {
		return e
	}
	lock, e := lockCredentials(path)
	if e != nil {
		return e
	}
	defer lock.Close()
	if _, e := os.Lstat(path); !errors.Is(e, os.ErrNotExist) {
		if e != nil {
			return e
		}
		return errors.New("a connection already exists, use opengencanvas-agent logout before authorizing another")
	}
	creds, e := c.authorize(ctx, readOnly, stderr)
	if e != nil {
		return e
	}
	if e := saveCredentials(path, creds); e != nil {
		return errors.Join(e, c.revoke(context.WithoutCancel(ctx), creds))
	}
	_, e = fmt.Fprintln(stderr, "OpenGenCanvas CLI connected.")
	return e
}

func (c *client) logout(ctx context.Context) error {
	path, e := c.credentialPath()
	if e != nil {
		return e
	}
	lock, e := lockCredentials(path)
	if e != nil {
		return e
	}
	defer lock.Close()
	creds, e := readCredentials(path)
	if errors.Is(e, os.ErrNotExist) {
		return nil
	}
	if e != nil {
		return e
	}
	if e := c.revoke(ctx, creds); e != nil {
		return e
	}
	return os.Remove(path)
}

func (c *client) authorize(ctx context.Context, readOnly bool, stderr io.Writer) (credentials, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	listener, e := (&net.ListenConfig{}).Listen(ctx, "tcp4", "127.0.0.1:0")
	if e != nil {
		return credentials{}, e
	}
	defer listener.Close()
	redirect := "http://" + listener.Addr().String() + "/callback"
	clientID, e := c.register(ctx, redirect)
	if e != nil {
		return credentials{}, e
	}
	state := rand.Text()
	verifier := rand.Text() + rand.Text()
	hash := sha256.Sum256([]byte(verifier))
	scope := "agent:read"
	if !readOnly {
		scope += " agent:run"
	}
	params := url.Values{
		"response_type":         {"code"},
		"client_id":             {clientID},
		"redirect_uri":          {redirect},
		"state":                 {state},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(hash[:])},
		"code_challenge_method": {"S256"},
		"scope":                 {scope},
		"resource":              {c.origin + mcpPath},
	}
	link := c.origin + oauthPath + "authorize?" + params.Encode()
	code, e := awaitCallback(ctx, listener, state, c.origin, link, stderr)
	if e != nil {
		return credentials{}, e
	}
	return c.exchange(ctx, clientID, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {redirect},
		"code_verifier": {verifier},
	})
}

func awaitCallback(
	ctx context.Context, listener net.Listener, state, issuer, link string, stderr io.Writer,
) (string, error) {
	codes := make(chan string, 1)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /callback", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		q := req.URL.Query()
		if req.Host != listener.Addr().String() || q.Get("state") != state || q.Get("iss") != issuer {
			http.Error(w, "Invalid OpenGenCanvas authorization response.", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		fmt.Fprintln(w, "OpenGenCanvas authorization response received. Return to your terminal.")
		select {
		case codes <- q.Get("code"):
		default:
		}
	})
	server := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		WriteTimeout:      5 * time.Second,
	}
	served := make(chan error, 1)
	go func() { served <- server.Serve(listener) }()
	defer func() {
		shutdown, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		if server.Shutdown(shutdown) != nil {
			server.Close()
		}
	}()
	if _, e := fmt.Fprintf(stderr, "Authorize OpenGenCanvas CLI on this device at:\n%s\n", link); e != nil {
		return "", e
	}
	select {
	case code := <-codes:
		if code == "" {
			return "", errors.New("OpenGenCanvas authorization was declined or returned no code")
		}
		return code, nil
	case e := <-served:
		return "", e
	case <-ctx.Done():
		return "", fmt.Errorf("waiting for browser authorization: %w", ctx.Err())
	}
}

func (c *client) register(ctx context.Context, redirect string) (string, error) {
	data, e := json.Marshal(map[string]any{
		"client_name":                "OpenGenCanvas CLI",
		"application_type":           "native",
		"token_endpoint_auth_method": "none",
		"redirect_uris":              []string{redirect},
	})
	if e != nil {
		return "", e
	}
	var registration struct {
		ClientID string `json:"client_id"`
	}
	e = c.oauthPost(ctx, "register", "application/json", bytes.NewReader(data), http.StatusCreated, &registration)
	if e != nil {
		return "", e
	}
	if registration.ClientID == "" {
		return "", errors.New("OpenGenCanvas registration returned no client ID")
	}
	return registration.ClientID, nil
}

func (c *client) exchange(ctx context.Context, clientID string, form url.Values) (credentials, error) {
	form.Set("client_id", clientID)
	form.Set("resource", c.origin+mcpPath)
	var tokens struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		TokenType    string `json:"token_type"`
		ExpiresIn    int64  `json:"expires_in"`
	}
	started := time.Now()
	if e := c.oauthForm(ctx, "token", form, &tokens); e != nil {
		return credentials{}, e
	}
	if tokens.AccessToken == "" || tokens.RefreshToken == "" || !strings.EqualFold(tokens.TokenType, "Bearer") ||
		tokens.ExpiresIn <= 0 || tokens.ExpiresIn > int64(time.Hour/time.Second) {
		return credentials{}, errors.New("OpenGenCanvas returned invalid OAuth tokens")
	}
	return credentials{
		ClientID:     clientID,
		AccessToken:  tokens.AccessToken,
		RefreshToken: tokens.RefreshToken,
		ExpiresAt:    started.Add(time.Duration(tokens.ExpiresIn) * time.Second),
	}, nil
}

func (c *client) revoke(ctx context.Context, creds credentials) error {
	return c.oauthForm(ctx, "revoke", url.Values{
		"client_id": {creds.ClientID},
		"token":     {creds.RefreshToken},
	}, nil)
}

func (c *client) oauthForm(ctx context.Context, action string, form url.Values, dst any) error {
	return c.oauthPost(ctx, action, "application/x-www-form-urlencoded",
		strings.NewReader(form.Encode()), http.StatusOK, dst)
}

func (c *client) oauthPost(
	ctx context.Context, action, contentType string, body io.Reader, expected int, dst any,
) error {
	req, e := http.NewRequestWithContext(ctx, http.MethodPost, c.origin+oauthPath+action, body)
	if e != nil {
		return e
	}
	req.Header.Set("Content-Type", contentType)
	res, e := c.http.Do(req)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	if res.StatusCode != expected {
		return fmt.Errorf("OpenGenCanvas OAuth %s returned HTTP %d", action, res.StatusCode)
	}
	if dst != nil && json.NewDecoder(io.LimitReader(res.Body, 16*1024)).Decode(dst) != nil {
		return fmt.Errorf("OpenGenCanvas OAuth %s returned invalid JSON", action)
	}
	return nil
}

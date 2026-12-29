package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

const loginAgain = "run opengencanvas-agent logout, then opengencanvas-agent login to authorize a new connection"

type credentials struct {
	ClientID       string    `json:"clientId"`
	AccessToken    string    `json:"accessToken"`
	RefreshToken   string    `json:"refreshToken"`
	ExpiresAt      time.Time `json:"expiresAt"`
	RefreshPending bool      `json:"refreshPending,omitempty"`
}

func (c *client) credentialPath() (string, error) {
	dir := os.Getenv("OPENGENCANVAS_AGENT_CONFIG_DIR")
	if dir == "" {
		config, e := os.UserConfigDir()
		if e != nil {
			return "", e
		}
		dir = filepath.Join(config, "opengencanvas-agent")
	}
	return filepath.Join(dir, fmt.Sprintf("%x.json", sha256.Sum256([]byte(c.origin)))), nil
}

func lockCredentials(path string) (*os.File, error) {
	dir := filepath.Dir(path)
	if e := os.MkdirAll(dir, 0700); e != nil {
		return nil, e
	}
	info, e := os.Lstat(dir)
	if e != nil {
		return nil, e
	}
	if !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("OpenGenCanvas CLI credential directory must be private (0700)")
	}
	file, e := os.OpenFile(path+".lock", os.O_CREATE|os.O_RDWR|syscall.O_NOFOLLOW, 0600)
	if e != nil {
		return nil, e
	}
	if e := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
		file.Close()
		if errors.Is(e, syscall.EWOULDBLOCK) {
			return nil, errors.New("another opengencanvas-agent process is updating this connection, try again shortly")
		}
		return nil, e
	}
	return file, nil
}

func readCredentials(path string) (credentials, error) {
	file, e := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if e != nil {
		return credentials{}, e
	}
	defer file.Close()
	info, e := file.Stat()
	if e != nil {
		return credentials{}, e
	}
	if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 8192 {
		return credentials{}, errors.New("OpenGenCanvas CLI credentials must be a private regular file (0600)")
	}
	var creds credentials
	if e := json.NewDecoder(file).Decode(&creds); e != nil {
		return credentials{}, errors.New("invalid OpenGenCanvas CLI credential file")
	}
	if creds.ClientID == "" || creds.AccessToken == "" || creds.RefreshToken == "" || creds.ExpiresAt.IsZero() {
		return credentials{}, errors.New("incomplete OpenGenCanvas CLI credential file")
	}
	return creds, nil
}

func saveCredentials(path string, creds credentials) error {
	file, e := os.CreateTemp(filepath.Dir(path), ".credentials-*")
	if e != nil {
		return e
	}
	defer os.Remove(file.Name())
	defer file.Close()
	if e := json.NewEncoder(file).Encode(creds); e != nil {
		return e
	}
	if e := file.Sync(); e != nil {
		return e
	}
	if e := file.Close(); e != nil {
		return e
	}
	if e := os.Rename(file.Name(), path); e != nil {
		return e
	}
	dir, e := os.Open(filepath.Dir(path))
	if e != nil {
		return e
	}
	defer dir.Close()
	return dir.Sync()
}

func (c *client) accessToken(ctx context.Context) (string, error) {
	path, e := c.credentialPath()
	if e != nil {
		return "", e
	}
	creds, e := readCredentials(path)
	if errors.Is(e, os.ErrNotExist) {
		return "", errors.New("run opengencanvas-agent login first")
	}
	if e != nil {
		return "", e
	}
	if time.Until(creds.ExpiresAt) > 30*time.Second {
		return creds.AccessToken, nil
	}
	return c.refresh(ctx, path)
}

func (c *client) refresh(ctx context.Context, path string) (string, error) {
	lock, e := lockCredentials(path)
	if e != nil {
		return "", e
	}
	defer lock.Close()
	creds, e := readCredentials(path)
	if e != nil {
		return "", e
	}
	if time.Until(creds.ExpiresAt) > 30*time.Second {
		return creds.AccessToken, nil
	}
	if creds.RefreshPending {
		return "", fmt.Errorf("previous token refresh was not confirmed, %s", loginAgain)
	}
	// Persist the attempt before sending it. Replaying a rotated token revokes the grant.
	creds.RefreshPending = true
	if e := saveCredentials(path, creds); e != nil {
		return "", e
	}
	out, e := c.exchange(ctx, creds.ClientID, url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {creds.RefreshToken},
	})
	if e != nil {
		return "", fmt.Errorf("refresh failed, %s: %w", loginAgain, e)
	}
	if e := saveCredentials(path, out); e != nil {
		return "", fmt.Errorf("could not save refreshed credentials: %w", e)
	}
	return out.AccessToken, nil
}

package config

import (
	"errors"
	"openmera.local/server/internal/auth"
	"os"
	"strings"
)

func withGoogle(c Config) (Config, error) {
	c.GoogleClientID = strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID"))
	if !auth.ValidGoogleClientID(c.GoogleClientID) {
		return Config{}, errors.New("invalid GOOGLE_CLIENT_ID")
	}
	return withFeishu(c)
}

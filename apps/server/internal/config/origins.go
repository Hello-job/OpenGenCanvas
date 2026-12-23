package config

import (
	"errors"
	"net/url"
	"os"
	"strings"
)

func configureOrigins(c *Config) error {
	c.PublicURL = strings.TrimRight(os.Getenv("PUBLIC_URL"), "/")
	if c.PublicURL == "" {
		c.PublicURL = "http://127.0.0.1:3030"
	}
	public, err := parseOrigin(c.PublicURL)
	if err != nil {
		return errors.New("PUBLIC_URL must be an HTTP(S) origin; HTTPS is required outside localhost")
	}
	c.AdminPublicURL = strings.TrimRight(os.Getenv("ADMIN_PUBLIC_URL"), "/")
	if c.AdminPublicURL == "" {
		return nil
	}
	admin, err := parseOrigin(c.AdminPublicURL)
	if err != nil {
		return errors.New("ADMIN_PUBLIC_URL must be an HTTP(S) origin; HTTPS is required outside localhost")
	}
	// The existing host-only session cookie is shared across ports, not across hostnames.
	if admin.Scheme != public.Scheme || admin.Hostname() != public.Hostname() {
		return errors.New("ADMIN_PUBLIC_URL must use the same scheme and hostname as PUBLIC_URL")
	}
	return nil
}

func parseOrigin(value string) (*url.URL, error) {
	u, err := url.Parse(value)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" ||
		u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil || u.Opaque != "" {
		return nil, errors.New("invalid origin")
	}
	if u.Scheme == "http" && u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1" && u.Hostname() != "::1" {
		return nil, errors.New("insecure origin")
	}
	return u, nil
}

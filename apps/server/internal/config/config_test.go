package config

import (
	"strings"
	"testing"
)

func TestLoadRejectsInvalidConfigurationWithoutLeakingCredentials(t *testing.T) {
	for _, value := range []string{"", "mysql://user:secret@localhost/test", "postgres://%secret"} {
		t.Setenv("DATABASE_URL", value)
		if _, err := Load(); err == nil {
			t.Fatalf("accepted invalid database configuration")
		}
	}
	t.Setenv("DATABASE_URL", "postgres://user:secret@localhost/opengencanvas")
	t.Setenv("HTTP_ADDR", "invalid")
	if _, err := Load(); err == nil {
		t.Fatal("accepted malformed listen address")
	}
	t.Setenv("HTTP_ADDR", "")
	c, err := Load()
	if err != nil || c.HTTPAddr != "127.0.0.1:8088" {
		t.Fatalf("unexpected default: %v", err)
	}
}

func TestAuthConfiguration(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user:secret@localhost/opengencanvas")
	t.Setenv("HTTP_ADDR", "127.0.0.1:8088")
	t.Setenv("SMTP_HOST", "")
	t.Setenv("PUBLIC_URL", "http://public.example.com")
	if _, err := Load(); err == nil {
		t.Fatal("accepted insecure public origin")
	}
	t.Setenv("PUBLIC_URL", "https://example.com/path")
	if _, err := Load(); err == nil {
		t.Fatal("accepted non-origin URL")
	}
	t.Setenv("PUBLIC_URL", "https://example.com")
	t.Setenv("SMTP_HOST", "smtp.example.com")
	t.Setenv("SMTP_FROM", "mailer@example.com")
	t.Setenv("SMTP_MODE", "plain")
	if _, err := Load(); err == nil {
		t.Fatal("accepted plaintext SMTP")
	}
	t.Setenv("SMTP_MODE", "tls")
	t.Setenv("SMTP_PORT", "")
	c, err := Load()
	if err != nil || c.SMTP.Port != 465 {
		t.Fatal("TLS configuration failed", err)
	}
	t.Setenv("SMTP_PORT", "invalid")
	if _, err := Load(); err == nil {
		t.Fatal("accepted invalid SMTP port")
	}
	t.Setenv("SMTP_PORT", "465")
	t.Setenv("TRUSTED_PROXIES", "not-an-ip")
	if _, err := Load(); err == nil {
		t.Fatal("accepted invalid proxy")
	}
}

func TestGoogleConfiguration(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user:secret@localhost/opengencanvas")
	t.Setenv("GOOGLE_CLIENT_ID", "truncated-client.")
	if _, err := Load(); err == nil {
		t.Fatal("invalid Google client accepted")
	}
	t.Setenv("GOOGLE_CLIENT_ID", "123456789-client.apps.googleusercontent.com")
	value, err := Load()
	if err != nil || value.GoogleClientID == "" {
		t.Fatal("Google configuration unavailable", err)
	}
	t.Setenv("GOOGLE_CLIENT_ID", "")
	value, err = Load()
	if err != nil || value.GoogleClientID != "" {
		t.Fatal("Google cannot be disabled", err)
	}
}

func TestOutboundDNSConfiguration(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user:secret@localhost/opengencanvas")
	t.Setenv("OUTBOUND_DNS_URL", "https://127.0.0.1/dns-query")
	if _, e := Load(); e == nil {
		t.Fatal("private DNS endpoint accepted")
	}
	t.Setenv("OUTBOUND_DNS_URL", "https://1.1.1.1/dns-query")
	c, e := Load()
	if e != nil || c.OutboundDNSURL != "https://1.1.1.1/dns-query" {
		t.Fatal("DNS setting not loaded", e)
	}
}

func TestFeishuConfiguration(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user:secret@localhost/opengencanvas")
	t.Setenv("HTTP_ADDR", "127.0.0.1:8088")
	t.Setenv("PUBLIC_URL", "https://example.com")
	t.Setenv("FEISHU_APP_ID", "cli_example")
	t.Setenv("FEISHU_APP_SECRET", "")
	if _, err := Load(); err == nil {
		t.Fatal("accepted incomplete Feishu configuration")
	}
	t.Setenv("FEISHU_APP_SECRET", "private-feishu-secret")
	cfg, err := Load()
	if err != nil || cfg.FeishuAppID != "cli_example" || cfg.FeishuAppSecret != "private-feishu-secret" {
		t.Fatal("configured Feishu app was not loaded")
	}
	t.Setenv("FEISHU_APP_SECRET", "private-feishu-secret\ninvalid")
	if _, err := Load(); err == nil || strings.Contains(err.Error(), "private-feishu-secret") {
		t.Fatal("invalid config accepted or secret leaked")
	}
}

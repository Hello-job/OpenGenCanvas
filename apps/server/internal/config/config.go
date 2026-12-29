package config

import (
	"errors"
	"net"
	"net/mail"
	"net/url"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/outbound"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	MetricsAddr, OTLPEndpoint string
	Pool                      database.PoolConfig
	SkillSandboxImage         string
	GoogleClientID            string
	FeishuAppID               string
	FeishuAppSecret           string
	RealtimeInternalURL       string
	RealtimeProxyKey          string
	StudioDockerBin           string
	StudioSandboxImage        string
	AgentNodeBin              string
	AgentRuntimePath          string
	OutboundDNSURL            string
	LocalStoragePath          string
	ModelEncryptionKey        string
	DatabaseURL               string
	HTTPAddr                  string
	PublicURL                 string
	AdminPublicURL            string
	SMTP                      auth.SMTPConfig
	TrustedProxies            []string

	AgentTitleConnectionID string
	AgentTitleModel        string
}

func Load() (Config, error) {
	c := Config{AgentNodeBin: os.Getenv("AGENT_NODE_BIN"), AgentRuntimePath: os.Getenv("AGENT_RUNTIME_PATH"), OutboundDNSURL: strings.TrimSpace(os.Getenv("OUTBOUND_DNS_URL")), LocalStoragePath: os.Getenv("LOCAL_STORAGE_PATH"), ModelEncryptionKey: os.Getenv("MODEL_ENCRYPTION_KEY"), DatabaseURL: os.Getenv("DATABASE_URL"), HTTPAddr: os.Getenv("HTTP_ADDR")}
	if err := configureTelemetry(&c); err != nil {
		return Config{}, err
	}
	if err := configurePool(&c); err != nil {
		return Config{}, err
	}
	c.StudioDockerBin = strings.TrimSpace(os.Getenv("STUDIO_DOCKER_BIN"))
	c.AgentTitleConnectionID = strings.TrimSpace(os.Getenv("AGENT_TITLE_CONNECTION_ID"))
	c.AgentTitleModel = strings.TrimSpace(os.Getenv("AGENT_TITLE_MODEL"))
	if c.AgentTitleModel == "" {
		c.AgentTitleModel = "qwen-flash"
	}
	c.RealtimeInternalURL = strings.TrimSpace(os.Getenv("REALTIME_INTERNAL_URL"))
	c.RealtimeProxyKey = strings.TrimSpace(os.Getenv("REALTIME_PROXY_KEY"))
	if c.RealtimeProxyKey != "" && (len(c.RealtimeProxyKey) < 32 || len(c.RealtimeProxyKey) > 128) {
		return Config{}, errors.New("invalid REALTIME_PROXY_KEY")
	}
	if c.RealtimeInternalURL == "" {
		c.RealtimeInternalURL = "http://127.0.0.1:8000"
	}
	if u, e := url.Parse(c.RealtimeInternalURL); e != nil || u.Scheme != "http" && u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" {
		return Config{}, errors.New("invalid REALTIME_INTERNAL_URL")
	}
	if err := configureSandboxes(&c); err != nil {
		return Config{}, err
	}
	if c.OutboundDNSURL != "" {
		if err := outbound.ValidateDNSURL(c.OutboundDNSURL); err != nil {
			return Config{}, err
		}
	}
	if c.LocalStoragePath == "" {
		c.LocalStoragePath = "data/media"
	}
	if c.HTTPAddr == "" {
		c.HTTPAddr = "127.0.0.1:8088"
	}
	u, err := url.Parse(c.DatabaseURL)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Host == "" || u.Path == "" {
		return Config{}, errors.New("DATABASE_URL must be a PostgreSQL URL with host and database")
	}
	if _, _, err := net.SplitHostPort(c.HTTPAddr); err != nil {
		return Config{}, errors.New("HTTP_ADDR must be host:port")
	}
	if err := configureOrigins(&c); err != nil {
		return Config{}, err
	}
	c.SMTP = auth.SMTPConfig{Host: os.Getenv("SMTP_HOST"), Username: os.Getenv("SMTP_USERNAME"), Password: os.Getenv("SMTP_PASSWORD"), From: os.Getenv("SMTP_FROM"), Mode: os.Getenv("SMTP_MODE")}
	if c.SMTP.Host != "" {
		if c.SMTP.Mode == "" {
			c.SMTP.Mode = "starttls"
		}
		if c.SMTP.Mode != "starttls" && c.SMTP.Mode != "tls" {
			return Config{}, errors.New("SMTP_MODE must be starttls or tls")
		}
		c.SMTP.Port = 587
		if c.SMTP.Mode == "tls" {
			c.SMTP.Port = 465
		}
		if value := os.Getenv("SMTP_PORT"); value != "" {
			port, e := strconv.Atoi(value)
			if e != nil || port < 1 || port > 65535 {
				return Config{}, errors.New("invalid SMTP_PORT")
			}
			c.SMTP.Port = port
		}
		if _, e := mail.ParseAddress(c.SMTP.From); e != nil {
			return Config{}, errors.New("SMTP_FROM must be a valid sender")
		}
		if (c.SMTP.Username == "") != (c.SMTP.Password == "") {
			return Config{}, errors.New("SMTP_USERNAME and SMTP_PASSWORD must be configured together")
		}
	}
	for _, proxy := range strings.Split(os.Getenv("TRUSTED_PROXIES"), ",") {
		proxy = strings.TrimSpace(proxy)
		if proxy == "" {
			continue
		}
		if net.ParseIP(proxy) == nil {
			if _, _, err := net.ParseCIDR(proxy); err != nil {
				return Config{}, errors.New("TRUSTED_PROXIES must contain IPs or CIDRs")
			}
		}
		c.TrustedProxies = append(c.TrustedProxies, proxy)
	}
	return withGoogle(c)
}

func configureSandboxes(c *Config) error {
	c.SkillSandboxImage = strings.TrimSpace(os.Getenv("SKILL_SANDBOX_IMAGE"))
	if c.SkillSandboxImage == "" {
		c.SkillSandboxImage = "opengencanvas-skill-runtime:local"
	}
	if strings.HasPrefix(c.SkillSandboxImage, "-") || strings.ContainsAny(c.SkillSandboxImage, " \t\r\n") {
		return errors.New("invalid SKILL_SANDBOX_IMAGE")
	}
	if c.StudioDockerBin == "" {
		c.StudioDockerBin = "docker"
	}
	c.StudioSandboxImage = strings.TrimSpace(os.Getenv("STUDIO_SANDBOX_IMAGE"))
	if c.StudioSandboxImage == "" {
		c.StudioSandboxImage = "opengencanvas-scene-runtime:local"
	}
	if strings.HasPrefix(c.StudioSandboxImage, "-") || strings.ContainsAny(c.StudioSandboxImage, " \t\r\n") {
		return errors.New("invalid STUDIO_SANDBOX_IMAGE")
	}

	return nil
}

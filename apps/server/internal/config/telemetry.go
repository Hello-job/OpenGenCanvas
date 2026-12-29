package config

import (
	"errors"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
)

func configureTelemetry(c *Config) error {
	c.MetricsAddr = strings.TrimSpace(os.Getenv("METRICS_ADDR"))
	if c.MetricsAddr != "" {
		_, port, err := net.SplitHostPort(c.MetricsAddr)
		n, e := strconv.Atoi(port)
		if err != nil || e != nil || n < 1 || n > 65535 {
			return errors.New("invalid METRICS_ADDR")
		}
	}
	c.OTLPEndpoint = strings.TrimSuffix(strings.TrimSpace(os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT")), "/")
	if c.OTLPEndpoint != "" {
		u, err := url.Parse(c.OTLPEndpoint)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" ||
			u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery {
			return errors.New("invalid OTEL_EXPORTER_OTLP_ENDPOINT")
		}
	}
	return nil
}

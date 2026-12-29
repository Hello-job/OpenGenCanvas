package config

import "testing"

func TestTelemetryConfig(t *testing.T) {
	t.Setenv("METRICS_ADDR", "127.0.0.1:9091")
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://collector:4318/")
	var cfg Config
	if err := configureTelemetry(&cfg); err != nil || cfg.OTLPEndpoint != "http://collector:4318" {
		t.Fatal(cfg.OTLPEndpoint, err)
	}
	for _, value := range []string{"no-port", ":0", "localhost:65536"} {
		t.Setenv("METRICS_ADDR", value)
		if configureTelemetry(&cfg) == nil {
			t.Errorf("invalid metrics address accepted: %s", value)
		}
	}
	t.Setenv("METRICS_ADDR", "")
	for _, value := range []string{"file:///tmp", "https://private@collector", "https://collector/?key=private"} {
		t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", value)
		if configureTelemetry(&cfg) == nil {
			t.Error("invalid telemetry endpoint accepted")
		}
	}
}

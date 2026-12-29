// Package observability owns one process-local registry. Business data, raw
// paths, upstream payloads and job arguments are never telemetry attributes.
package observability

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/riverqueue/river"
	"go.opentelemetry.io/contrib/bridges/otelslog"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	sdklog "go.opentelemetry.io/otel/sdk/log"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

type Monitor struct {
	river.MiddlewareDefaults
	registry   *prometheus.Registry
	log        *slog.Logger
	traces     *sdktrace.TracerProvider
	logs       *sdklog.LoggerProvider
	tracer     trace.Tracer
	http, jobs *prometheus.HistogramVec
	active     *prometheus.GaugeVec
	failures   *prometheus.CounterVec
	leader     prometheus.Gauge
	browser    *prometheus.CounterVec
}

func New(ctx context.Context, role string, db *sql.DB, log *slog.Logger, endpoint string) (*Monitor, error) {
	m := &Monitor{registry: prometheus.NewRegistry(), log: log}
	m.http = histogram("http_request", "HTTP response time", []string{"method", "route", "status"})
	m.jobs = histogram("job", "River work attempt time", []string{"queue", "outcome"})
	m.active = prometheus.NewGaugeVec(prometheus.GaugeOpts{
		Name: "ogc_active_jobs", Help: "River attempts currently executing."}, []string{"queue"})
	m.failures = prometheus.NewCounterVec(prometheus.CounterOpts{
		Name: "ogc_maintenance_failures_total", Help: "Failed maintenance cycles."}, []string{"operation"})
	m.browser = prometheus.NewCounterVec(prometheus.CounterOpts{
		Name: "ogc_browser_errors_total", Help: "Sampled client exceptions."}, []string{"app", "kind"})
	m.leader = prometheus.NewGauge(prometheus.GaugeOpts{
		Name: "ogc_maintenance_leader", Help: "Owns maintenance schedules."})
	info := prometheus.NewGauge(prometheus.GaugeOpts{Name: "ogc_process_info", Help: "Running role.",
		ConstLabels: prometheus.Labels{"role": role}})
	info.Set(1)
	m.registry.MustRegister(info, m.http, m.jobs, m.active, m.failures, m.leader, m.browser,
		collectors.NewGoCollector())
	if db != nil {
		m.registry.MustRegister(collectors.NewDBStatsCollector(db, "main"))
		if role == "serve" || role == "worker-system" {
			m.registry.MustRegister(newBacklog(db))
		}
	}
	if err := m.configureTelemetry(ctx, role, endpoint); err != nil {
		return nil, err
	}
	return m, nil
}

func histogram(name, help string, labels []string) *prometheus.HistogramVec {
	return prometheus.NewHistogramVec(prometheus.HistogramOpts{Name: "ogc_" + name + "_duration_seconds",
		Help:    help + " in seconds.",
		Buckets: []float64{.005, .025, .1, .25, .5, 1, 2, 5, 15, 30, 60, 180, 600, 1800, 3600}}, labels)
}

func (m *Monitor) configureTelemetry(ctx context.Context, role, endpoint string) error {
	res := resource.NewSchemaless(attribute.String("service.name", "opengencanvas-"+role))
	options := []sdktrace.TracerProviderOption{sdktrace.WithResource(res)}
	if endpoint != "" {
		exp, err := otlptracehttp.New(ctx, otlptracehttp.WithEndpointURL(endpoint+"/v1/traces"))
		if err != nil {
			return errors.New("initialize trace exporter failed")
		}
		out, err := otlploghttp.New(ctx, otlploghttp.WithEndpointURL(endpoint+"/v1/logs"))
		if err != nil {
			_ = exp.Shutdown(ctx)
			return errors.New("initialize log exporter failed")
		}
		options = append(options, sdktrace.WithBatcher(exp))
		m.logs = sdklog.NewLoggerProvider(sdklog.WithResource(res),
			sdklog.WithProcessor(sdklog.NewBatchProcessor(out)))
		remote := otelslog.NewHandler("opengencanvas", otelslog.WithLoggerProvider(m.logs))
		remoteHandler := remote.WithAttrs([]slog.Attr{slog.String("role", role)})
		m.log = slog.New(slog.NewMultiHandler(m.log.Handler(), remoteHandler))
	}
	m.traces = sdktrace.NewTracerProvider(options...)
	m.tracer = m.traces.Tracer("opengencanvas")
	return nil
}

func (m *Monitor) Close() {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if m.logs != nil {
		if err := m.logs.Shutdown(ctx); err != nil {
			slog.Warn("log export shutdown failed")
		}
	}
	if err := m.traces.Shutdown(ctx); err != nil {
		slog.Warn("trace export shutdown failed")
	}
}

func (m *Monitor) Leader(on bool) {
	if on {
		m.leader.Set(1)
	} else {
		m.leader.Set(0)
	}
}

func (m *Monitor) MaintenanceFailure(operation string) {
	m.failures.WithLabelValues(operation).Inc()
	m.log.Warn("maintenance failed", "operation", operation)
}

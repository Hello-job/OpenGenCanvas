package observability

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

func (m *Monitor) Handler(ready func(context.Context) error) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /metrics", promhttp.HandlerFor(m.registry, promhttp.HandlerOpts{MaxRequestsInFlight: 2}))
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if ready(ctx) != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusOK)
	})
	return mux
}

func (m *Monitor) HTTP(c *gin.Context) {
	route, method := c.FullPath(), c.Request.Method
	if route == "" {
		route = "unmatched"
	}
	switch method {
	case "GET", "HEAD", "OPTIONS", "POST", "PUT", "DELETE", "PATCH":
	default:
		method = "OTHER"
	}
	start := time.Now()
	ctx, span := m.tracer.Start(c.Request.Context(), method+" "+route, trace.WithSpanKind(trace.SpanKindServer),
		trace.WithAttributes(attribute.String("http.route", route), attribute.String("http.request.method", method)))
	defer span.End()
	tid := span.SpanContext().TraceID().String()
	c.Header("X-Trace-ID", tid)
	c.Request = c.Request.WithContext(ctx)
	c.Next()
	duration := time.Since(start)
	status := c.Writer.Status()
	id := c.Writer.Header().Get("X-Request-ID")
	span.SetAttributes(attribute.Int("http.response.status_code", status), attribute.String("request.id", id))
	if status >= 500 {
		span.SetStatus(codes.Error, "server error")
	}
	m.http.WithLabelValues(method, route, strconv.Itoa(status)).Observe(duration.Seconds())
	m.log.InfoContext(ctx, "http", "request_id", id, "trace_id", tid, "method", method, "path", route,
		"status", status, "duration_ms", duration.Milliseconds())
}

// Two closed sets keep browser reports bounded. Never collect stacks, URLs or
// arbitrary browser text, including messages that may contain user prompts.
func (m *Monitor) BrowserError(c *gin.Context) {
	var in struct {
		App  string `json:"app"`
		Kind string `json:"kind"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 128)
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF ||
		(in.App != "web" && in.App != "admin") ||
		(in.Kind != "error" && in.Kind != "unhandledrejection") {
		c.AbortWithStatus(http.StatusBadRequest)
		return
	}
	m.browser.WithLabelValues(in.App, in.Kind).Inc()
	m.log.WarnContext(c.Request.Context(), "browser exception", "app", in.App, "kind", in.Kind)
	c.Status(http.StatusNoContent)
}

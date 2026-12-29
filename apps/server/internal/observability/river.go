package observability

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/trace"
)

const traceKey = "ogc_traceparent"

// Only persist W3C traceparent. No baggage, tokens or provider details. River
// uniqueness continues to use the original args, including for continuations.
func (m *Monitor) InsertMany(ctx context.Context, params []*rivertype.JobInsertParams,
	next func(context.Context) ([]*rivertype.JobInsertResult, error)) ([]*rivertype.JobInsertResult, error) {
	ctx, span := m.tracer.Start(ctx, "river.enqueue", trace.WithSpanKind(trace.SpanKindProducer))
	defer span.End()
	carrier := propagation.MapCarrier{}
	propagation.TraceContext{}.Inject(ctx, carrier)
	value, _ := json.Marshal(carrier.Get("traceparent"))
	for _, p := range params {
		meta := map[string]json.RawMessage{}
		if len(p.Metadata) != 0 && json.Unmarshal(p.Metadata, &meta) != nil || meta == nil {
			continue
		}
		meta[traceKey] = value
		if raw, err := json.Marshal(meta); err == nil {
			p.Metadata = raw
		}
	}
	rows, err := next(ctx)
	if err != nil {
		span.SetStatus(codes.Error, "insert failed")
	}
	return rows, err
}

func (m *Monitor) Work(ctx context.Context, job *rivertype.JobRow, next func(context.Context) error) (err error) {
	var meta struct {
		Parent string `json:"ogc_traceparent"`
	}
	if json.Unmarshal(job.Metadata, &meta) == nil && meta.Parent != "" {
		ctx = propagation.TraceContext{}.Extract(ctx, propagation.MapCarrier{"traceparent": meta.Parent})
	}
	ctx, span := m.tracer.Start(ctx, "river.work "+job.Queue, trace.WithSpanKind(trace.SpanKindConsumer),
		trace.WithAttributes(attribute.String("messaging.destination.name", job.Queue),
			attribute.Int64("river.job.id", job.ID), attribute.Int("river.attempt", job.Attempt)))
	defer span.End()
	start := time.Now()
	gauge := m.active.WithLabelValues(job.Queue)
	gauge.Inc()
	defer gauge.Dec()
	outcome := "panic"
	defer func() {
		duration := time.Since(start)
		m.jobs.WithLabelValues(job.Queue, outcome).Observe(duration.Seconds())
		if outcome == "error" || outcome == "panic" {
			span.SetStatus(codes.Error, outcome)
		}
		if outcome != "snoozed" {
			m.log.InfoContext(ctx, "river work", "queue", job.Queue, "kind", job.Kind, "job_id", job.ID,
				"attempt", job.Attempt, "outcome", outcome, "duration_ms", duration.Milliseconds(),
				"trace_id", span.SpanContext().TraceID().String())
		}
	}()
	err = next(ctx)
	var snooze *river.JobSnoozeError
	var canceled *river.JobCancelError
	switch {
	case err == nil:
		outcome = "ok"
	case errors.As(err, &snooze):
		outcome = "snoozed"
	case errors.As(err, &canceled), errors.Is(err, context.Canceled):
		outcome = "canceled"
	default:
		outcome = "error"
	}
	return err
}

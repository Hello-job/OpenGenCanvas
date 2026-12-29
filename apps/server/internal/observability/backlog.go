package observability

import (
	"context"
	"database/sql"
	"time"

	"github.com/prometheus/client_golang/prometheus"
)

// Only the system role scrapes cluster-wide tables. Count runnable work, not
// future polls. Never report a failed query as an empty queue.
type backlog struct {
	db             *sql.DB
	up, count, age *prometheus.Desc
}

func newBacklog(db *sql.DB) *backlog {
	return &backlog{db: db,
		up:    prometheus.NewDesc("ogc_backlog_sample_success", "Database backlog query succeeded.", nil, nil),
		count: prometheus.NewDesc("ogc_backlog_items", "Runnable jobs or outstanding records.", []string{"queue"}, nil),
		age: prometheus.NewDesc("ogc_backlog_oldest_seconds", "Oldest due job or outstanding record age.",
			[]string{"queue"}, nil)}
}

func (b *backlog) Describe(ch chan<- *prometheus.Desc) {
	ch <- b.up
	ch <- b.count
	ch <- b.age
}

const backlogSQL = `
WITH queues(name) AS (VALUES ('default'),('images'),('agents'),('image-reconcile'),('agent-titles'))
SELECT name, count(j.id), coalesce(extract(epoch from now()-min(j.scheduled_at)),0)
FROM queues LEFT JOIN river_job j ON j.queue=name AND j.state IN ('available','retryable','scheduled')
 AND j.scheduled_at<=now() GROUP BY name
UNION ALL SELECT 'realtime',count(*),coalesce(extract(epoch from now()-min(created_at)),0) FROM centrifugo_outbox
UNION ALL SELECT 'uncertain',count(*),coalesce(extract(epoch from now()-min(updated_at)),0)
 FROM credit_execution_charges WHERE state='uncertain'`

func (b *backlog) Collect(ch chan<- prometheus.Metric) {
	ok := 0.0
	defer func() { ch <- prometheus.MustNewConstMetric(b.up, prometheus.GaugeValue, ok) }()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	rows, err := b.db.QueryContext(ctx, backlogSQL)
	if err != nil {
		return
	}
	defer rows.Close()
	var samples []prometheus.Metric
	for rows.Next() {
		var name string
		var n, seconds float64
		if rows.Scan(&name, &n, &seconds) != nil {
			return
		}
		samples = append(samples, prometheus.MustNewConstMetric(b.count, prometheus.GaugeValue, n, name),
			prometheus.MustNewConstMetric(b.age, prometheus.GaugeValue, max(seconds, 0), name))
	}
	if rows.Err() != nil {
		return
	}
	for _, s := range samples {
		ch <- s
	}
	ok = 1
}

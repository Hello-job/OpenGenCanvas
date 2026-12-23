package storefront

import (
	"context"
	"time"

	"gorm.io/gorm"
)

type CallAnalytics struct {
	PhaseSamples  int64                `json:"phaseSamples"`
	QueueP95MS    *int64               `json:"queueP95Ms,omitempty" gorm:"column:queue_p95_ms"`
	ProviderP95MS *int64               `json:"providerP95Ms,omitempty" gorm:"column:provider_p95_ms"`
	ArchiveP95MS  *int64               `json:"archiveP95Ms,omitempty" gorm:"column:archive_p95_ms"`
	DAU           int64                `json:"dau"`
	WAU           int64                `json:"wau"`
	MAU           int64                `json:"mau"`
	Requests      int64                `json:"requests"`
	ActiveUsers   int64                `json:"activeUsers"`
	P50DurationMS *int64               `json:"p50DurationMs,omitempty" gorm:"column:p50_duration_ms"`
	P95DurationMS *int64               `json:"p95DurationMs,omitempty" gorm:"column:p95_duration_ms"`
	Models        []CallModelAnalytics `json:"models" gorm:"-"`
}

type CallModelAnalytics struct {
	ModelID       string `json:"modelId"`
	ModelName     string `json:"modelName"`
	Requests      int64  `json:"requests"`
	ActiveUsers   int64  `json:"activeUsers"`
	P50DurationMS *int64 `json:"p50DurationMs,omitempty" gorm:"column:p50_duration_ms"`
	P95DurationMS *int64 `json:"p95DurationMs,omitempty" gorm:"column:p95_duration_ms"`
}

const callDurationSQL = `
 round(percentile_cont(0.50) WITHIN GROUP (ORDER BY elapsed)::numeric)::bigint AS p50_duration_ms,
 round(percentile_cont(0.95) WITHIN GROUP (ORDER BY elapsed)::numeric)::bigint AS p95_duration_ms`

const phasePercentiles = `,
 count(*) FILTER (WHERE queue_ms IS NOT NULL OR provider_ms IS NOT NULL OR archive_ms IS NOT NULL) AS phase_samples,
 round(percentile_cont(0.95) WITHIN GROUP (ORDER BY queue_ms)::numeric)::bigint AS queue_p95_ms,
 round(percentile_cont(0.95) WITHIN GROUP (ORDER BY provider_ms)::numeric)::bigint AS provider_p95_ms,
 round(percentile_cont(0.95) WITHIN GROUP (ORDER BY archive_ms)::numeric)::bigint AS archive_p95_ms`

func (s *Service) CallAnalytics(ctx context.Context, f CallLogFilter) (CallAnalytics, error) {
	out := CallAnalytics{Models: []CallModelAnalytics{}}
	q, err := s.filterCallLogs(ctx, f)
	if err != nil {
		return out, err
	}
	floor := minTime(f.From, f.To.Add(-30*24*time.Hour))
	source := q.Where("a.created_at>=? AND a.created_at<? AND a.status<>'skipped'", floor, f.To).
		Select(`a.created_at,c.actor_id,coalesce(c.model_id,a.channel_model_id::text) AS model_id,
 coalesce(nullif(c.model_name,''),m.name,'') AS model_name,
 CASE WHEN a.status IN ('succeeded','rejected','failed') THEN
 greatest(0,extract(epoch FROM a.updated_at-a.created_at)*1000) END AS elapsed,` + callPhaseTimes)
	db := s.DB.WithContext(ctx)
	var activity struct{ DAU, WAU, MAU int64 }
	if err := db.Table("(?) recent", source).Select(`
 count(DISTINCT actor_id) FILTER (WHERE actor_id<>'' AND created_at>=?) AS dau,
 count(DISTINCT actor_id) FILTER (WHERE actor_id<>'' AND created_at>=?) AS wau,
 count(DISTINCT actor_id) FILTER (WHERE actor_id<>'' AND created_at>=?) AS mau`,
		f.To.Add(-24*time.Hour), f.To.Add(-7*24*time.Hour), f.To.Add(-30*24*time.Hour),
	).Scan(&activity).Error; err != nil {
		return out, err
	}
	window := db.Table("(?) recent", source).Where("created_at>=?", f.From)
	if err := window.Session(&gorm.Session{}).Select(
		"count(*) AS requests,count(DISTINCT nullif(actor_id,'')) AS active_users," +
			callDurationSQL + phasePercentiles,
	).Scan(&out).Error; err != nil {
		return out, err
	}
	err = window.Select(
		"model_id,max(model_name) AS model_name,count(*) AS requests," +
			"count(DISTINCT nullif(actor_id,'')) AS active_users," + callDurationSQL,
	).Group("model_id").Order("requests DESC,model_id").Limit(200).Scan(&out.Models).Error
	out.DAU, out.WAU, out.MAU = activity.DAU, activity.WAU, activity.MAU
	return out, err
}

func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

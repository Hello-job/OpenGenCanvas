package models

import (
	"context"
	"encoding/json"
	"time"

	"opengencanvas.local/server/internal/platform"
)

type RouteHealth struct {
	Requests24h      int64      `json:"requests24h" gorm:"column:requests_24h"`
	Succeeded24h     int64      `json:"succeeded24h" gorm:"column:succeeded_24h"`
	Known24h         int64      `json:"known24h" gorm:"column:known_24h"`
	P95DurationMS24h int64      `json:"p95DurationMs24h" gorm:"column:p95_duration_ms_24h"`
	LatestError      string     `json:"latestError,omitempty"`
	LatestFailureAt  *time.Time `json:"latestFailureAt,omitempty"`
	RecentOutcomes   []string   `json:"recentOutcomes,omitempty" gorm:"-"`
	RecentJSON       string     `json:"-" gorm:"column:recent_json"`

	ConnectionID      string               `json:"connectionId"`
	ChannelModelID    string               `json:"channelModelId,omitempty"`
	Succeeded         int64                `json:"succeeded"`
	Failed            int64                `json:"failed"`
	Uncertain         int64                `json:"uncertain"`
	AverageDurationMS int64                `json:"averageDurationMs" gorm:"column:duration_ms"`
	Block             *platform.RouteBlock `json:"block,omitempty" gorm:"-"`
}

// The latency is time to a known terminal outcome (including polling and
// archival). Skipped routes and unresolved submissions have no such outcome.
func (s *Directory) RouteHealth(ctx context.Context) ([]RouteHealth, error) {
	tx := s.DB.WithContext(ctx)
	blocks, err := platform.ActiveRouteBlocks(tx)
	if err != nil {
		return nil, err
	}
	var stats []RouteHealth
	err = tx.Raw(routeHealthSQL, time.Now().UTC()).Scan(&stats).Error
	if err != nil {
		return nil, err
	}
	byRoute := make(map[[2]string]RouteHealth, len(stats))
	for _, r := range stats {
		if err := json.Unmarshal([]byte(r.RecentJSON), &r.RecentOutcomes); err != nil {
			return nil, err
		}
		r.LatestError = SafeCallReason(r.LatestError)
		byRoute[[2]string{r.ConnectionID, r.ChannelModelID}] = r
	}
	// Include channels and models without history, even if temporarily blocked.
	var bindings []RouteHealth
	err = tx.Table("provider_connections c").Select("c.id AS connection_id,m.id AS channel_model_id").
		Joins("LEFT JOIN published_models m ON m.connection_id=c.id").
		Where("c.deleted_at IS NULL").
		Order("c.id,m.id").Scan(&bindings).Error
	if err != nil {
		return nil, err
	}
	rows := make([]RouteHealth, 0, len(bindings))
	add := func(channel, model string) {
		r := byRoute[[2]string{channel, model}]
		r.ConnectionID, r.ChannelModelID = channel, model
		if b, ok := blocks.For(channel, model); ok {
			r.Block = &b
		}
		rows = append(rows, r)
	}
	var last string
	for _, r := range bindings {
		if r.ConnectionID != last {
			add(r.ConnectionID, "")
			last = r.ConnectionID
		}
		if r.ChannelModelID != "" {
			add(r.ConnectionID, r.ChannelModelID)
		}
	}
	return rows, nil
}

// The two partitions derive model and channel statistics from the same attempts.
// Restrict recent result aggregation to ten outcomes per partition.
const routeHealthSQL = `
WITH timed AS (
 SELECT a.business_id,a.attempt,a.channel_model_id,a.connection_id,a.status,a.reason,a.created_at,a.updated_at,
 t.now - interval '1 day' AS cutoff
 FROM model_route_attempts a CROSS JOIN (SELECT ?::timestamptz AS now) t
 WHERE a.created_at >= t.now - interval '7 days' AND a.status <> 'skipped'
), ranked AS (
 SELECT connection_id,channel_model_id,created_at,updated_at,status,reason,cutoff,
 row_number() OVER (PARTITION BY connection_id,channel_model_id
  ORDER BY updated_at DESC,business_id,attempt) AS recent
 FROM (
  SELECT timed.* FROM timed
  UNION ALL
  SELECT business_id,attempt,NULL,connection_id,status,reason,created_at,updated_at,cutoff FROM timed
 ) a
)
SELECT connection_id,channel_model_id,
 count(*) FILTER (WHERE status='succeeded') AS succeeded,
 count(*) FILTER (WHERE status IN ('rejected','failed')) AS failed,
 count(*) FILTER (WHERE status='uncertain') AS uncertain,
 coalesce(round(avg(extract(epoch FROM updated_at-created_at)*1000)
  FILTER (WHERE status IN ('succeeded','rejected','failed'))),0)::bigint AS duration_ms,
 count(*) FILTER (WHERE created_at>=cutoff) AS requests_24h,
 count(*) FILTER (WHERE created_at>=cutoff AND status='succeeded') AS succeeded_24h,
 count(*) FILTER (WHERE created_at>=cutoff AND status IN ('succeeded','rejected','failed')) AS known_24h,
 coalesce(round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM updated_at-created_at)*1000)
  FILTER (WHERE created_at>=cutoff AND status IN ('succeeded','rejected','failed'))::numeric),0)::bigint
  AS p95_duration_ms_24h,
 coalesce((array_agg(reason ORDER BY recent)
  FILTER (WHERE status IN ('rejected','failed','uncertain')))[1],'') AS latest_error,
 max(updated_at) FILTER (WHERE status IN ('rejected','failed','uncertain')) AS latest_failure_at,
 coalesce(json_agg(status ORDER BY recent) FILTER (WHERE recent<=10),'[]')::text AS recent_json
FROM ranked GROUP BY connection_id,channel_model_id`

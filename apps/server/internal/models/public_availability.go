package models

import (
	"context"
	"time"
)

const minimumAvailabilitySamples = 10

type PublicAvailability struct {
	SuccessRate24h *float64                `json:"successRate24h,omitempty"`
	Days           []PublicAvailabilityDay `json:"days"`
}

type PublicAvailabilityDay struct {
	Date        string   `json:"date"`
	SuccessRate *float64 `json:"successRate,omitempty"`
}

type publicAvailabilityKey struct{}

func WithPublicAvailability(ctx context.Context) context.Context {
	return context.WithValue(ctx, publicAvailabilityKey{}, true)
}

func PublicAvailabilityRequested(ctx context.Context) bool {
	requested, _ := ctx.Value(publicAvailabilityKey{}).(bool)
	return requested
}

type dayOutcomes struct{ Total, Success int64 }

type routeDay struct {
	ChannelModelID string
	Bucket         int
	Total, Success int64
}

func (s *Directory) PublicRouteStats(ctx context.Context, eligible map[string][]string, visible []string,
) (map[string]*PublicAvailability, error) {
	ids := map[string]bool{}
	for _, id := range visible {
		if len(eligible[id]) == 0 {
			eligible[id] = []string{id}
		}
		for _, route := range eligible[id] {
			ids[route] = true
		}
	}
	out := map[string]*PublicAvailability{}
	if len(ids) == 0 {
		return out, nil
	}
	routes := make([]string, 0, len(ids))
	for route := range ids {
		routes = append(routes, route)
	}
	now := time.Now().UTC()
	days, err := s.routeAvailabilityDays(ctx, now, routes)
	if err != nil {
		return nil, err
	}
	for _, id := range visible {
		if row := availabilityFor(eligible[id], days, now); row != nil {
			out[id] = row
		}
	}
	return out, nil
}

func (s *Directory) routeAvailabilityDays(ctx context.Context, now time.Time, routes []string,
) (map[string][8]dayOutcomes, error) {
	var rows []routeDay
	start := now.Truncate(24*time.Hour).AddDate(0, 0, -6)
	source := s.DB.WithContext(ctx).Model(&RouteAttempt{}).
		Select("channel_model_id,created_at,status").
		Where("channel_model_id IN ? AND created_at >= ? AND created_at <= ?", routes, start, now).
		Where("status IN ('succeeded','rejected','failed')")
	err := s.DB.WithContext(ctx).Raw(`
 WITH observations AS (?)
 SELECT channel_model_id,floor(extract(epoch FROM created_at-?::timestamptz)/86400)::int AS bucket,
 count(*) AS total,count(*) FILTER (WHERE status='succeeded') AS success
 FROM observations GROUP BY channel_model_id,bucket
 UNION ALL
 SELECT channel_model_id,7,count(*),count(*) FILTER (WHERE status='succeeded')
 FROM observations WHERE created_at>=? GROUP BY channel_model_id`,
		source, start, now.Add(-24*time.Hour)).Scan(&rows).Error
	days := map[string][8]dayOutcomes{}
	for _, row := range rows {
		if row.Bucket < 0 || row.Bucket > 7 {
			continue
		}
		stats := days[row.ChannelModelID]
		stats[row.Bucket] = dayOutcomes{Total: row.Total, Success: row.Success}
		days[row.ChannelModelID] = stats
	}
	return days, err
}

func availabilityFor(routes []string, stats map[string][8]dayOutcomes, now time.Time,
) *PublicAvailability {
	var total [8]dayOutcomes
	for _, id := range routes {
		for i, row := range stats[id] {
			total[i].Total += row.Total
			total[i].Success += row.Success
		}
	}
	available := PublicAvailability{SuccessRate24h: availabilityRate(total[7])}
	show := available.SuccessRate24h != nil
	start := now.UTC().Truncate(24*time.Hour).AddDate(0, 0, -6)
	for i := 0; i < 7; i++ {
		r := availabilityRate(total[i])
		show = show || r != nil
		available.Days = append(available.Days, PublicAvailabilityDay{
			Date: start.AddDate(0, 0, i).Format(time.DateOnly), SuccessRate: r,
		})
	}
	if !show {
		return nil
	}
	return &available
}

func availabilityRate(row dayOutcomes) *float64 {
	if row.Total < minimumAvailabilitySamples {
		return nil
	}
	value := float64(row.Success) / float64(row.Total)
	return &value
}

func SliceModelIDs(rows []PublicModel) []string {
	ids := make([]string, len(rows))
	for i := range rows {
		ids[i] = rows[i].ID
	}
	return ids
}

func SliceChatIDs(rows []ChatModel) []string {
	ids := make([]string, len(rows))
	for i := range rows {
		ids[i] = rows[i].ID
	}
	return ids
}

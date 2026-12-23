package agent

import (
	"context"
	"time"
)

type UsageDay struct {
	Date     string `json:"date"`
	Sessions int64  `json:"sessions"`
	Tokens   int64  `json:"tokens"`
}

type UsageSummary struct {
	MissingUsage  int64      `json:"missingUsage"`
	StartDate     string     `json:"startDate"`
	EndDate       string     `json:"endDate"`
	TotalSessions int64      `json:"totalSessions"`
	TotalTokens   int64      `json:"totalTokens"`
	Days          []UsageDay `json:"days"`
}

// Usage reports lifetime totals and sparse Beijing calendar days in one database snapshot.
func (s *Service) Usage(ctx context.Context, user string) (UsageSummary, error) {
	beijing := time.FixedZone("Asia/Shanghai", 8*60*60)
	year, month, day := time.Now().In(beijing).Date()
	end := time.Date(year, month, day, 0, 0, 0, 0, beijing)
	start := time.Date(year, month-11, 1, 0, 0, 0, 0, beijing)
	db := s.DB.ORM.WithContext(ctx)
	sessions := db.Model(&Session{}).Where("user_id = ? AND NOT internal", user).
		Select("created_at AS occurred_at, 1 AS sessions, NULL::jsonb AS counters")
	// A provider receipt can arrive after a run has already stopped. Use it as
	// a fallback for the same call so it is counted once and legacy data still works.
	steps := db.Table("agent_steps AS step").
		Joins("JOIN agent_runs AS run ON run.id = step.run_id").
		Joins(`LEFT JOIN credit_execution_charges AS charge ON charge.actor_id = run.user_id
			AND charge.business_id = 'model:' || run.id || ':' || step.id`).
		Where("run.user_id = ? AND step.kind = 'model'", user).
		Select(`step.created_at AS occurred_at, 0 AS sessions,
			COALESCE(NULLIF(step.usage, '{}'::jsonb), charge.usage) AS counters`)
	memory := db.Table("agent_memory_calls AS call").
		Joins("JOIN agent_memory_operations AS operation ON operation.id = call.operation_id").
		Joins("JOIN agent_runs AS run ON run.id = operation.run_id").
		Joins(`LEFT JOIN credit_execution_charges AS charge ON charge.actor_id = run.user_id
			AND charge.business_id = 'memory:' || operation.id || ':' || call.id`).
		Where("run.user_id = ?", user).
		Select(`call.created_at AS occurred_at, 0 AS sessions,
			COALESCE(NULLIF(call.usage, '{}'::jsonb), charge.usage) AS counters`)
	var days []struct {
		UsageDay
		Missing int64
	}
	err := db.Table("(? UNION ALL ? UNION ALL ?) AS activity", sessions, steps, memory).
		Select(`CASE WHEN occurred_at >= ? AND occurred_at < ?
			THEN to_char(occurred_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') ELSE '' END AS date,
			SUM(sessions) AS sessions,
            COUNT(*) FILTER (WHERE sessions=0 AND COALESCE(`+
			`counters->>'total_tokens',counters->>'prompt_tokens',counters->>'input_tokens'`+
			`,counters->>'completion_tokens',counters->>'output_tokens') IS NULL) AS missing,
            COALESCE(SUM(COALESCE((counters->>'total_tokens')::numeric,
			COALESCE((counters->>'prompt_tokens')::numeric, (counters->>'input_tokens')::numeric, 0) +
			COALESCE((counters->>'completion_tokens')::numeric, (counters->>'output_tokens')::numeric, 0)
			)), 0) AS tokens`,
			start, end.AddDate(0, 0, 1)).Group("date").Order("date").Scan(&days).Error
	if err != nil {
		return UsageSummary{}, err
	}
	summary := UsageSummary{
		StartDate: start.Format(time.DateOnly), EndDate: end.Format(time.DateOnly), Days: []UsageDay{},
	}
	for _, row := range days {
		summary.MissingUsage += row.Missing
		summary.TotalSessions += row.Sessions
		summary.TotalTokens += row.Tokens
		if row.Date != "" && (row.Sessions > 0 || row.Tokens > 0) {
			summary.Days = append(summary.Days, row.UsageDay)
		}
	}
	return summary, nil
}

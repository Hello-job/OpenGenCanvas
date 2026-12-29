package models

import (
	"context"
	"log/slog"
	"regexp"
	"slices"
	"time"

	"opengencanvas.local/server/internal/outbound"
)

const callRequestPageSize = 25

var upstreamRequestKinds = []string{"submit", "poll", "upload", "cancel", "download", "receipt"}

type CallRequest struct {
	ID         int64     `json:"id,string" gorm:"primaryKey"`
	BusinessID string    `json:"-"`
	Attempt    int       `json:"-"`
	Kind       string    `json:"kind"`
	Method     string    `json:"method"`
	StatusCode *int      `json:"statusCode,omitempty"`
	Failure    string    `json:"failure,omitempty"`
	DurationMS int64     `json:"durationMs" gorm:"column:duration_ms"`
	StartedAt  time.Time `json:"startedAt"`
}

func (CallRequest) TableName() string { return "model_upstream_requests" }

type CallRequestPage struct {
	Rows    []CallRequest `json:"rows"`
	HasMore bool          `json:"hasMore"`
}

func (s *Directory) TrackUpstreamRequests(ctx context.Context, business string, attempt int) context.Context {
	return outbound.WithRequestRecorder(ctx, func(ctx context.Context, record outbound.RequestRecord) {
		stored := CallRequest{BusinessID: business, Attempt: attempt, Kind: record.Kind,
			Method: record.Method, Failure: record.Failure, DurationMS: record.DurationMS, StartedAt: record.StartedAt}
		if record.StatusCode != 0 {
			stored.StatusCode = &record.StatusCode
		}
		final, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
		defer cancel()
		if err := s.DB.WithContext(final).Create(&stored).Error; err != nil {
			slog.Warn("upstream request log unavailable", "operation", record.Kind)
		}
	})
}

func (s *Directory) CallRequests(ctx context.Context, business string, attempt int, kind string,
	before int64,
) (CallRequestPage, error) {
	out := CallRequestPage{Rows: []CallRequest{}}
	if !callBusiness.MatchString(business) || attempt < 1 || before < 0 ||
		(kind != "" && !slices.Contains(upstreamRequestKinds, kind)) {
		return out, ErrInvalid
	}
	db := s.DB.WithContext(ctx)
	var parent RouteAttempt
	parentQuery := db.Select("business_id").Where("business_id=? AND attempt=?", business, attempt)
	if err := parentQuery.Take(&parent).Error; err != nil {
		return out, LookupError(err)
	}
	q := db.Where("business_id=? AND attempt=?", business, attempt)
	if kind != "" {
		q = q.Where("kind=?", kind)
	}
	if before > 0 {
		q = q.Where("id<?", before)
	}
	err := q.Order("id DESC").Limit(callRequestPageSize + 1).Find(&out.Rows).Error
	if len(out.Rows) > callRequestPageSize {
		out.Rows, out.HasMore = out.Rows[:callRequestPageSize], true
	}
	return out, err
}

var callCode = regexp.MustCompile(
	`^(upstream_|agent_|channel_|outbound_|model_|storage_|asset_|media_)[a-z0-9_]{2,56}$`,
)
var callBusiness = regexp.MustCompile(`^[a-zA-Z0-9_:-]{1,180}$`)

func SafeCallReason(code string) string {
	if callCode.MatchString(code) {
		return code
	}
	if code != "" {
		return "other"
	}
	return ""
}

func ValidBusinessID(v string) bool  { return callBusiness.MatchString(v) }
func ValidRequestKind(k string) bool { return k == "" || slices.Contains(upstreamRequestKinds, k) }

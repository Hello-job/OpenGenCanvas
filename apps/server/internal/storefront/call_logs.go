package storefront

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/models"
)

type CallLogFilter struct {
	From, To           time.Time
	ChannelID, ModelID string
	Status, Request    string
	OrderState         string
	Offset             int
}

type CallLog struct {
	QueueMS    *int64 `json:"queueMs,omitempty" gorm:"column:queue_ms"`
	ProviderMS *int64 `json:"providerMs,omitempty" gorm:"column:provider_ms"`
	ArchiveMS  *int64 `json:"archiveMs,omitempty" gorm:"column:archive_ms"`
	models.RouteAttempt
	ActorID        string `json:"actorId,omitempty"`
	OrderID        string `json:"orderId,omitempty"`
	ModelName      string `json:"modelName,omitempty"`
	ModelID        string `json:"modelId"`
	ConnectionName string `json:"connectionName,omitempty"`
	Kind           string `json:"kind,omitempty"`
	WalletState    string `json:"walletState,omitempty"`
	DurationMS     *int64 `json:"durationMs,omitempty"`
}

type CallLogPage struct {
	Rows  []CallLog `json:"rows"`
	Total int64     `json:"total"`
}

type CallLogAsset struct {
	ID          string `json:"id"`
	ContentType string `json:"contentType"`
}

type CallLogDetail struct {
	CallLog
	Attempts []CallLog      `json:"attempts"`
	Assets   []CallLogAsset `json:"assets"`
}

// Preserve NULL for historical dispatches without a measured phase transition.
const callPhaseTimes = `
 CASE WHEN a.queued_at IS NOT NULL THEN greatest(0,round(extract(epoch FROM a.created_at-a.queued_at)*1000))::bigint
 END AS queue_ms,
 CASE WHEN a.output_ready_at IS NOT NULL
 THEN greatest(0,round(extract(epoch FROM a.output_ready_at-a.created_at)*1000))::bigint END AS provider_ms,
 CASE WHEN a.archived_at IS NOT NULL AND a.output_ready_at IS NOT NULL
 THEN greatest(0,round(extract(epoch FROM a.archived_at-a.output_ready_at)*1000))::bigint END AS archive_ms`

const callLogSelect = `a.business_id,a.attempt,a.channel_model_id,a.channel_revision,a.connection_id,a.status,
 a.reason,a.upstream_request_id,a.created_at,a.updated_at,
 coalesce(c.actor_id,'') AS actor_id,c.id AS order_id,coalesce(c.model_id,a.channel_model_id::text) AS model_id,
 coalesce(nullif(c.model_name,''),m.name,'') AS model_name,coalesce(p.name,'') AS connection_name,
 coalesce(c.kind,'') AS kind,coalesce(c.state,'') AS wallet_state,
 CASE WHEN a.status IN ('succeeded','failed','rejected') THEN
 greatest(0,round(extract(epoch FROM a.updated_at-a.created_at)*1000))::bigint END AS duration_ms,` + callPhaseTimes

var callRequest = regexp.MustCompile(`^[a-zA-Z0-9._:/-]{1,180}$`)

func (r *CallLog) sanitize() {
	r.Reason = models.SafeCallReason(r.Reason)
	r.UpstreamRequestID = safeUpstreamRequestID(r.UpstreamRequestID)
}

func safeUpstreamRequestID(id string) string {
	if !callRequest.MatchString(id) || strings.Contains(id, "://") {
		return ""
	}
	return id
}

func (s *Service) baseCallLogs(ctx context.Context) *gorm.DB {
	return s.DB.WithContext(ctx).Table("model_route_attempts a").
		Joins("LEFT JOIN credit_execution_charges c ON c.business_id=a.business_id").
		Joins("LEFT JOIN provider_connections p ON p.id=a.connection_id").
		Joins("LEFT JOIN published_models m ON m.id=a.channel_model_id")
}

func (s *Service) filterCallLogs(ctx context.Context, f CallLogFilter) (*gorm.DB, error) {
	if !f.From.Before(f.To) || f.To.Sub(f.From) > 90*24*time.Hour || f.Offset < 0 || f.Offset > 100000 ||
		(f.ChannelID != "" && !models.ValidID(f.ChannelID)) || (f.ModelID != "" && !models.ValidID(f.ModelID)) {
		return nil, models.ErrInvalid
	}
	q := s.baseCallLogs(ctx)
	if f.ChannelID != "" {
		q = q.Where("a.connection_id = ?", f.ChannelID)
	}
	if f.ModelID != "" {
		q = q.Where("(a.channel_model_id = ? OR c.model_id = ?)", f.ModelID, f.ModelID)
	}
	if f.Status != "" {
		statuses := []string{
			"submitting", "rejected", "processing", "saving", "succeeded", "failed", "uncertain", "skipped",
		}
		if !slices.Contains(statuses, f.Status) {
			return nil, models.ErrInvalid
		}
		q = q.Where("a.status = ?", f.Status)
	}
	if f.OrderState != "" {
		if !slices.Contains([]string{"reserved", "uncertain", "settled", "released", "legacy_exempt", "unpriced"},
			f.OrderState) {
			return nil, models.ErrInvalid
		}
		q = q.Where("c.state=?", f.OrderState)
	}
	if f.Request != "" {
		if len([]rune(f.Request)) > 180 || strings.ContainsFunc(f.Request, unicode.IsControl) {
			return nil, models.ErrInvalid
		}
		q = q.Where(`(a.upstream_request_id = ? OR a.business_id = ? OR c.id::text = ? OR c.actor_id = ?
 OR strpos(lower(p.name), lower(?)) > 0 OR strpos(lower(m.name), lower(?)) > 0
 OR strpos(lower(c.model_name), lower(?)) > 0)`, f.Request, f.Request, f.Request, f.Request,
			f.Request, f.Request, f.Request)
	}
	return q, nil
}

func (s *Service) CallLogs(ctx context.Context, f CallLogFilter) (CallLogPage, error) {
	page := CallLogPage{Rows: []CallLog{}}
	q, e := s.filterCallLogs(ctx, f)
	if e != nil {
		return page, e
	}
	q = q.Where("a.created_at>=? AND a.created_at<?", f.From, f.To)
	if e := q.Session(&gorm.Session{}).Count(&page.Total).Error; e != nil {
		return page, e
	}
	page.Rows, e = callLogRows(q, f.Offset, 20)
	return page, e
}

func callLogRows(q *gorm.DB, offset, take int) ([]CallLog, error) {
	rows := []CallLog{}
	err := q.Select(callLogSelect).Order("a.created_at DESC, a.business_id, a.attempt DESC").
		Limit(take).Offset(offset).Scan(&rows).Error
	for i := range rows {
		rows[i].sanitize()
	}
	return rows, err
}

func (s *Service) CallLogExport(ctx context.Context, f CallLogFilter) ([]CallLog, error) {
	q, e := s.filterCallLogs(ctx, f)
	if e != nil {
		return nil, e
	}
	rows, e := callLogRows(q.Where("a.created_at>=? AND a.created_at<?", f.From, f.To), 0, 10001)
	if e == nil && len(rows) > 10000 {
		return nil, models.ErrInvalid
	}
	return rows, e
}

func (s *Service) CallLogDetail(ctx context.Context, business string, attempt int) (CallLogDetail, error) {
	detail := CallLogDetail{Assets: []CallLogAsset{}}
	if !models.ValidBusinessID(business) || attempt < 1 {
		return detail, models.ErrInvalid
	}
	rows, err := callLogRows(s.baseCallLogs(ctx).Where("a.business_id = ?", business), 0, 100)
	if err != nil {
		return detail, err
	}
	for _, r := range rows {
		if r.Attempt == attempt {
			detail.Attempts, detail.CallLog = rows, r
			break
		}
	}
	if detail.Attempt == 0 {
		return detail, models.ErrNotFound
	}
	q := s.callAssetQuery(ctx, detail.BusinessID, detail.Attempt, detail.Kind)
	if q == nil {
		return detail, nil
	}
	err = q.Select("ma.id,ma.content_type").Order("ma.created_at,ma.id").Limit(20).Scan(&detail.Assets).Error
	return detail, err
}

func (s *Service) callAssetQuery(ctx context.Context, business string, attempt int, kind string) *gorm.DB {
	task, ok := strings.CutPrefix(business, "media:")
	if !ok || !models.ValidID(task) {
		return nil
	}
	table := map[string]string{"image": "image_assets", "video": "video_assets", "audio": "audio_assets"}[kind]
	if table == "" {
		return nil
	}
	return s.DB.WithContext(ctx).Table(table+" ma").
		Joins("JOIN image_tasks t ON t.id=ma.task_id AND t.scope_id=ma.scope_id").
		Where("t.id=? AND t.route_attempt=? AND t.status='succeeded'", task, attempt)
}

func (s *Service) CallLogMedia(ctx context.Context, actor, business string, attempt int, id string,
) (assets.Asset, error) {
	var asset assets.Asset
	if actor == "" || !models.ValidID(id) {
		return asset, models.ErrInvalid
	}
	detail, err := s.CallLogDetail(ctx, business, attempt)
	if err != nil {
		return asset, err
	}
	q := s.callAssetQuery(ctx, business, attempt, detail.Kind)
	if q == nil {
		return asset, models.ErrNotFound
	}
	if err := q.Select("ma.*").Where("ma.id=?", id).Take(&asset).Error; err != nil {
		return asset, models.LookupError(err)
	}
	// Log authorization before releasing bytes. No provider responses, prompts, URLs or storage keys are exposed.
	err = s.DB.WithContext(ctx).Table("admin_call_asset_access").Create(map[string]any{
		"actor_id": actor, "business_id": business, "attempt": attempt, "asset_id": id,
	}).Error
	return asset, err
}

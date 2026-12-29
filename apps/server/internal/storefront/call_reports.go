package storefront

import (
	"context"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
)

const (
	callReportPageSize = 20
	CallReportLimit    = 10000
)

type CallRequestReportRow struct {
	models.CallRequest
	Dispatch CallLog `json:"dispatch" gorm:"embedded;embeddedPrefix:dispatch_"`
}

type CallRequestReportPage struct {
	Rows  []CallRequestReportRow `json:"rows"`
	Total int64                  `json:"total"`
}

type CallReconciliationRow struct {
	CallLog
	ScopeID            string
	ParentOrderID      string
	Mode               string
	UpstreamState      string
	QuoteID            string
	OrderLimit         *int64
	OrderConsumed      *int64
	ReservationID      string
	ReservationState   string
	WalletConsumed     *int64
	WalletRefunded     *int64
	PurchaseStatus     string
	PurchaseCurrency   string
	PurchaseAmount     string
	PurchaseSource     string
	PurchaseEvidenceID string
	PurchaseReceiptID  string
}

func validReportKind(kind string) bool {
	return models.ValidRequestKind(kind)
}

const reportRequestSelect = `u.id,u.kind,u.method,u.status_code,u.failure,u.duration_ms,u.started_at,
 a.business_id AS dispatch_business_id,a.attempt AS dispatch_attempt,a.status AS dispatch_status,
 a.channel_model_id AS dispatch_channel_model_id,a.channel_revision AS dispatch_channel_revision,
 a.connection_id AS dispatch_connection_id,a.upstream_request_id AS dispatch_upstream_request_id,
 a.reason AS dispatch_reason,a.created_at AS dispatch_created_at,a.updated_at AS dispatch_updated_at,
 coalesce(c.kind,'') AS dispatch_kind,coalesce(c.state,'') AS dispatch_wallet_state,
 coalesce(c.actor_id,'') AS dispatch_actor_id,c.id AS dispatch_order_id,
 coalesce(c.model_id,a.channel_model_id::text) AS dispatch_model_id,
 coalesce(nullif(c.model_name,''),m.name,'') AS dispatch_model_name,
 coalesce(p.name,'') AS dispatch_connection_name`

func (s *Service) requestReportQuery(ctx context.Context, f CallLogFilter, kind string) (*gorm.DB, error) {
	if !validReportKind(kind) {
		return nil, models.ErrInvalid
	}
	q, err := s.filterCallLogs(ctx, f)
	if err != nil {
		return nil, err
	}
	q = q.Joins("JOIN model_upstream_requests u ON u.business_id=a.business_id AND u.attempt=a.attempt").
		Where("u.started_at>=? AND u.started_at<?", f.From, f.To)
	if kind != "" {
		q = q.Where("u.kind=?", kind)
	}
	return q, nil
}

func (s *Service) RequestReport(ctx context.Context, f CallLogFilter, kind string) (CallRequestReportPage, error) {
	out := CallRequestReportPage{Rows: []CallRequestReportRow{}}
	q, err := s.requestReportQuery(ctx, f, kind)
	if err != nil {
		return out, err
	}
	if err = q.Session(&gorm.Session{}).Count(&out.Total).Error; err != nil {
		return out, err
	}
	out.Rows, err = requestReportRows(q, f.Offset, callReportPageSize)
	return out, err
}

func (s *Service) RequestReportExport(ctx context.Context, f CallLogFilter,
	kind string,
) ([]CallRequestReportRow, error) {
	q, err := s.requestReportQuery(ctx, f, kind)
	if err != nil {
		return nil, err
	}
	rows, err := requestReportRows(q, 0, CallReportLimit+1)
	if err == nil && len(rows) > CallReportLimit {
		return nil, models.ErrInvalid
	}
	return rows, err
}

func requestReportRows(q *gorm.DB, offset, limit int) ([]CallRequestReportRow, error) {
	rows := []CallRequestReportRow{}
	err := q.Select(reportRequestSelect).Order("u.started_at DESC,u.id DESC").Offset(offset).Limit(limit).
		Scan(&rows).Error
	for i := range rows {
		rows[i].Dispatch.sanitize()
	}
	return rows, err
}

// Purchase receipts belong to their dispatch. The reservation and order total
// appear only on the final dispatch, so totals cannot count the same debit twice.
const reconciliationSelect = `,
 coalesce(c.scope_id,'') AS scope_id,coalesce(parent.id::text,'') AS parent_order_id,
 coalesce(c.mode,'') AS mode,coalesce(c.upstream_state,'') AS upstream_state,
 coalesce(c.quote_id::text,'') AS quote_id,
 CASE WHEN a.attempt=c.route_attempt+1 THEN c.amount END AS order_limit,
 CASE WHEN a.attempt=c.route_attempt+1 THEN c.consumed END AS order_consumed,
 coalesce(r.id::text,'') AS reservation_id,coalesce(r.state,'') AS reservation_state,
 CASE WHEN r.state IN ('settled','released') THEN r.consumed END AS wallet_consumed,
 CASE WHEN r.state IN ('settled','released') THEN r.refunded END AS wallet_refunded,
 CASE
  WHEN c.id IS NULL THEN 'no_order'
  WHEN EXISTS (SELECT 1 FROM supplier_cost_evidence d WHERE d.charge_id=c.id AND d.attempt=a.attempt
   AND NOT d.confirmed AND d.id>coalesce(e.id,0)) THEN 'disputed'
  WHEN e.id IS NOT NULL OR (a.attempt=c.route_attempt+1 AND c.supplier_bill IS NOT NULL) THEN 'recorded'
  WHEN a.status IN ('succeeded','failed','uncertain')
   OR (a.status='rejected' AND a.encrypted_receipt_route IS NOT NULL) THEN 'missing'
  WHEN a.status IN ('skipped','rejected') THEN a.status
  ELSE 'pending'
 END AS purchase_status,
 coalesce(e.currency,CASE WHEN a.attempt=c.route_attempt+1 THEN c.supplier_bill->>'currency' END,'')
  AS purchase_currency,
 coalesce(e.amount,CASE WHEN a.attempt=c.route_attempt+1 THEN coalesce(nullif(c.supplier_bill->>'amount',''),
  CASE WHEN c.supplier_bill->>'currency'='QUOTA' THEN c.supplier_bill->>'credits' END) END,'') AS purchase_amount,
 CASE WHEN e.id IS NOT NULL THEN 'confirmed_evidence'
  ELSE coalesce(CASE WHEN a.attempt=c.route_attempt+1 THEN c.supplier_bill->>'source' END,'')
 END AS purchase_source,
 coalesce(e.id::text,'') AS purchase_evidence_id,
 coalesce(CASE WHEN a.attempt=c.route_attempt+1 THEN c.supplier_bill->>'requestId' END,'') AS purchase_receipt_id`

func (s *Service) CallReconciliationExport(
	ctx context.Context, f CallLogFilter, kind string,
) ([]CallReconciliationRow, error) {
	if !validReportKind(kind) {
		return nil, models.ErrInvalid
	}
	q, err := s.filterCallLogs(ctx, f)
	if err != nil {
		return nil, err
	}
	if kind == "" {
		q = q.Where("a.created_at>=? AND a.created_at<?", f.From, f.To)
	} else {
		q = q.Where(`EXISTS (SELECT 1 FROM model_upstream_requests u WHERE u.business_id=a.business_id
 AND u.attempt=a.attempt AND u.kind=? AND u.started_at>=? AND u.started_at<?)`, kind, f.From, f.To)
	}
	var rows []CallReconciliationRow
	err = q.Joins("LEFT JOIN credit_execution_charges parent ON parent.business_id=c.parent_business_id").
		Joins("LEFT JOIN credit_reservations r ON r.business_id=a.business_id AND a.attempt=c.route_attempt+1").
		Joins(`LEFT JOIN LATERAL (SELECT e.id,e.currency,e.amount FROM supplier_cost_evidence e
 WHERE e.charge_id=c.id AND e.attempt=a.attempt AND e.confirmed ORDER BY e.id DESC LIMIT 1) e ON true`).
		Select(callLogSelect + reconciliationSelect).Order("a.created_at DESC,a.business_id,a.attempt DESC").
		Limit(CallReportLimit + 1).Scan(&rows).Error
	if err == nil && len(rows) > CallReportLimit {
		return nil, models.ErrInvalid
	}
	for i := range rows {
		rows[i].sanitize()
		rows[i].PurchaseReceiptID = safeUpstreamRequestID(rows[i].PurchaseReceiptID)
	}
	return rows, err
}

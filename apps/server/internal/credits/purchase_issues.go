package credits

import (
	"context"
	"strings"
	"time"
)

type PurchaseIssue struct {
	OrderID        string    `json:"orderId"`
	Attempt        int       `json:"attempt"`
	ChannelModelID string    `json:"channelModelId"`
	Status         string    `json:"status"`
	CanRefresh     bool      `json:"canRefresh"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

type PurchaseIssuesPage struct {
	Items   []PurchaseIssue `json:"items"`
	HasMore bool            `json:"hasMore"`
}

const purchaseIssueStatus = `CASE
 WHEN EXISTS (SELECT 1 FROM supplier_cost_evidence pending WHERE pending.charge_id=c.id
  AND pending.attempt=a.attempt AND NOT pending.confirmed AND pending.id>coalesce(
  (SELECT max(e.id) FROM supplier_cost_evidence e WHERE e.charge_id=c.id AND e.attempt=a.attempt AND e.confirmed),0))
 THEN 'disputed'
 WHEN (a.status IN ('succeeded','failed','uncertain') OR
 (a.status='rejected' AND a.encrypted_receipt_route IS NOT NULL AND a.attempt<c.route_attempt+1)) AND NOT EXISTS (
  SELECT 1 FROM supplier_cost_evidence e WHERE e.charge_id=c.id AND e.attempt=a.attempt AND e.confirmed)
 AND (a.attempt<>c.route_attempt+1 OR c.supplier_bill IS NULL)
 THEN 'missing' END`

func (s *Service) PurchaseIssues(
	ctx context.Context, actor, channel, state string, offset int,
) (PurchaseIssuesPage, error) {
	out := PurchaseIssuesPage{Items: []PurchaseIssue{}}
	if offset < 0 || offset > 1000000 || len(channel) > 200 ||
		strings.TrimSpace(channel) != channel || state != "" && state != "missing" && state != "disputed" {
		return out, ErrInvalid
	}
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return out, err
	}
	attempts := tx.Table("model_route_attempts a").
		Joins("JOIN credit_execution_charges c ON c.business_id=a.business_id").
		Where("NOT c.is_budget AND a.status IN ('succeeded','failed','uncertain','rejected')").
		Select("c.id AS order_id,a.attempt,a.channel_model_id,a.updated_at," +
			"(a.attempt=c.route_attempt+1 OR (a.encrypted_receipt_route IS NOT NULL AND a.upstream_request_id<>''))" +
			" AS can_refresh," + purchaseIssueStatus + " AS status")
	if channel != "" {
		attempts = attempts.Where("a.channel_model_id::text=?", channel)
	}
	q := tx.Table("(?) as issues", attempts).Where("status IS NOT NULL")
	if state != "" {
		q = q.Where("status=?", state)
	}
	err := q.Order("updated_at DESC,order_id DESC,attempt DESC").Offset(offset).Limit(21).Scan(&out.Items).Error
	if len(out.Items) == 21 {
		out.Items, out.HasMore = out.Items[:20], true
	}
	return out, err
}

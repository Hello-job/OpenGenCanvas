package agent

import (
	"context"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
)

type ProviderAttemptRef struct {
	ID      string `json:"id"`
	Attempt int    `json:"attempt"`
}

type ProviderAttemptReview struct {
	ProviderAttemptRef
	Status string `json:"status"`
}

func (s *Service) ReviewProviderAttempts(
	ctx context.Context, actor string, inputs []ProviderAttemptRef,
) ([]ProviderAttemptReview, error) {
	if len(inputs) < 1 || len(inputs) > 20 {
		return nil, credits.ErrInvalid
	}
	seen := map[ProviderAttemptRef]bool{}
	for _, in := range inputs {
		if !validID(in.ID) || in.Attempt < 1 || seen[in] {
			return nil, credits.ErrInvalid
		}
		seen[in] = true
	}
	db := s.DB.ORM.WithContext(ctx)
	if err := trialAdmin(db, actor); err != nil {
		return nil, err
	}
	out := make([]ProviderAttemptReview, 0, len(inputs))
	for _, in := range inputs {
		status := s.reviewProviderAttempt(ctx, db, actor, in)
		out = append(out, ProviderAttemptReview{ProviderAttemptRef: in, Status: status})
	}
	return out, nil
}

func (s *Service) reviewProviderAttempt(ctx context.Context, db *gorm.DB, actor string, in ProviderAttemptRef) string {
	var row struct {
		models.RouteAttempt
		CurrentAttempt int
	}
	res := db.Table("model_route_attempts a").Select("a.*,c.route_attempt+1 AS current_attempt").
		Joins("JOIN credit_execution_charges c ON c.business_id=a.business_id").
		Where("c.id=? AND a.attempt=?", in.ID, in.Attempt).Limit(1).Find(&row)
	if res.Error != nil || res.RowsAffected != 1 {
		return "unavailable"
	}
	if row.Status == "rejected" && len(row.EncryptedReceiptRoute) > 0 {
		return s.reviewRejectedAttempt(ctx, db, actor, row.RouteAttempt)
	}
	if row.Attempt == row.CurrentAttempt {
		items, err := s.ReviewProviderLogs(ctx, []string{in.ID})
		if err != nil || len(items) != 1 {
			return "unavailable"
		}
		return items[0].Status
	}
	return "unsupported"
}

func (s *Service) reviewRejectedAttempt(
	ctx context.Context, db *gorm.DB, actor string, a models.RouteAttempt,
) string {
	conn, model, err := s.Models.OpenReceiptRoute(a)
	if err != nil {
		return "unavailable"
	}
	claim := db.Model(&a).Where("receipt_check_at<=now()").
		UpdateColumn("receipt_check_at", gorm.Expr("now()+interval '10 minutes'"))
	if claim.Error != nil {
		return "unavailable"
	}
	if claim.RowsAffected != 1 {
		return "cooldown"
	}
	ctx = s.Models.TrackUpstreamRequests(ctx, a.BusinessID, a.Attempt)
	bill, err := s.rejectedAttemptBill(ctx, a, conn, model)
	if err != nil {
		return "unavailable"
	}
	if bill == nil {
		return "not_found"
	}
	if err := db.Transaction(func(tx *gorm.DB) error {
		return credits.RecordRejectedAttemptReceiptTx(tx, actor, a, bill)
	}); err != nil {
		return "unavailable"
	}
	return "matched"
}

func (s *Service) rejectedAttemptBill(ctx context.Context, a models.RouteAttempt,
	conn models.RuntimeConnection, model string,
) (*metering.Receipt, error) {
	if !conn.NewAPIReceipts {
		bill, _ := s.Media.Upstream.ReadBill(ctx, conn, a.UpstreamRequestID)
		return bill, nil
	}
	client, err := s.Gateway.Bound(conn.BaseURL, conn.APIKey, conn.Headers)
	if err != nil {
		return nil, err
	}
	log, err := (newapi.ReceiptWindow{}).Lookup(ctx, client, a.UpstreamRequestID, model)
	if err != nil || log == nil {
		return nil, err
	}
	return log.Receipt(), nil
}

package agent

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
)

func (s *Service) receiptRoute(ctx context.Context, a models.RouteAttempt) (models.RuntimeConnection, error) {
	if id, ok := strings.CutPrefix(a.BusinessID, "media:"); ok {
		return s.Media.ReceiptConnection(ctx, id, a)
	}
	var conn models.RuntimeConnection
	parts := strings.Split(a.BusinessID, ":")
	if len(parts) != 3 || parts[0] != "model" {
		return conn, nil
	}
	var run Run
	if err := s.DB.ORM.WithContext(ctx).First(&run, "id=?", parts[1]).Error; err != nil {
		return conn, err
	}
	if run.ConnectionID != a.ConnectionID {
		return conn, nil
	}
	var snap snapshot
	if err := s.Models.OpenExecution(run.ID, run.EncryptedSnapshot, &snap); err != nil {
		return conn, err
	}
	if snap.NewAPIReceipts {
		return conn, nil
	}
	return models.RuntimeConnection{Provider: "openai-compatible", BaseURL: snap.BaseURL,
		APIKey: snap.APIKey, Headers: snap.Headers}, nil
}

// Only terminal, correlated outcomes are eligible. No generation or submission is retried.
func providerLogCandidates(db *gorm.DB) *gorm.DB {
	return db.Table("model_route_attempts a").Select("a.*").
		Joins("JOIN credit_execution_charges c ON c.business_id=a.business_id AND c.route_attempt+1=a.attempt").
		Where("a.status IN ('succeeded','failed') AND a.upstream_request_id<>'' AND c.upstream_state=a.status").
		Where("c.state IN ('uncertain','settled','released')")
}

func (s *Service) RefreshProviderLogs(ctx context.Context) error {
	db := s.DB.ORM.WithContext(ctx)
	var rows []models.RouteAttempt
	err := providerLogCandidates(db).Where(`(c.supplier_bill IS NULL OR
 (c.upstream_state='succeeded' AND (c.pricing_status='metered' OR c.price_snapshot #>> '{supplier,unit}'='token')
 AND (NOT (jsonb_exists_any(c.usage, ARRAY['completion_tokens','output_tokens'])) OR
 (coalesce(c.price_snapshot->>'settlement','') <> 'apimart_billed_tokens'
 AND NOT (jsonb_exists_any(c.usage, ARRAY['prompt_tokens','input_tokens'])))))
 OR (c.state='uncertain' AND c.upstream_state='failed'
 AND c.supplier_bill->>'source'='apimart_task_status' AND NOT EXISTS
 (SELECT FROM supplier_cost_evidence e WHERE e.charge_id=c.id AND e.attempt=a.attempt
 AND NOT e.confirmed AND e.evidence LIKE 'apimart_request_log %')))`).
		Where("a.receipt_check_at<=now() AND a.updated_at>=now()-interval '7 days'").
		Order("a.receipt_check_at,a.created_at").Limit(20).Scan(&rows).Error
	if err != nil {
		return err
	}
	var failures error
	for _, a := range rows {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		_, err := s.refreshProviderLog(ctx, a)
		failures = errors.Join(failures, err)
	}
	return failures
}

func (s *Service) refreshProviderLog(ctx context.Context, a models.RouteAttempt) (string, error) {
	db := s.DB.ORM.WithContext(ctx)
	claim := db.Model(&a).Where("receipt_check_at<=now()").
		UpdateColumn("receipt_check_at", gorm.Expr("now()+interval '10 minutes'"))
	if claim.Error != nil || claim.RowsAffected == 0 {
		return "cooldown", claim.Error
	}
	conn, err := s.receiptRoute(ctx, a)
	if err != nil {
		return "", err
	}
	if !models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
		return "unsupported", db.Model(&a).UpdateColumn("receipt_check_at", gorm.Expr("'infinity'::timestamptz")).Error
	}
	client := s.Media.Upstream
	if strings.HasPrefix(a.BusinessID, "model:") {
		client = &apimart.Client{HTTP: s.Client}
	}
	bill, usage := client.ReadBill(ctx, conn, a.UpstreamRequestID)
	if bill == nil {
		return "not_found", nil
	}
	return "matched", db.Transaction(func(tx *gorm.DB) error {
		return credits.ApplyProviderLogTx(tx, a.BusinessID, a.UpstreamRequestID, bill, usage)
	})
}

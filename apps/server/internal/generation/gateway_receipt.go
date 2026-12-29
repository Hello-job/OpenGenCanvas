package generation

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
)

func gatewayMediaCandidates(db *gorm.DB) *gorm.DB {
	return db.Table("image_tasks t").
		Select("t.id,t.connection_id,t.upstream_task_id,t.gateway_request_id," +
			"t.upstream_model,t.encrypted_runtime,t.synchronous,t.route_attempt").
		Joins("JOIN credit_execution_charges c ON c.business_id='media:' || t.id::text").
		Where("t.new_api_receipts AND t.upstream_task_id<>'' AND c.route_attempt+1=t.route_attempt").
		Where("c.state IN ('uncertain','settled','released')").
		Where(`(t.status='succeeded' AND (c.upstream_state='succeeded' OR
 (c.state='released' AND t.recovery_result_verified))) OR
 (t.status IN ('failed','uncertain') AND c.upstream_state IN ('failed','unknown','succeeded'))`)
}

// Gateway receipts never authorize resubmission. Failed or unknown results can
// receive cost evidence, but only archived results can settle as successful.
func (s *Service) RefreshGatewayImageReceipts(ctx context.Context) error {
	var tasks []Task
	err := gatewayMediaCandidates(s.DB.ORM.WithContext(ctx)).
		Where("c.supplier_bill IS NULL AND t.updated_at>=now()-interval '7 days'").
		Where("t.gateway_receipt_check_at<=now()").Order("t.gateway_receipt_check_at,t.updated_at").Limit(100).
		Find(&tasks).Error
	if err != nil {
		return err
	}
	window := newapi.ReceiptWindow{}
	var failures error
	for _, task := range tasks {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		_, err := s.lookupGatewayMediaReceipt(ctx, window, task)
		failures = errors.Join(failures, err)
	}
	return failures
}

func (s *Service) ReviewGatewayMediaReceipt(ctx context.Context, id string) (string, error) {
	var task Task
	r := gatewayMediaCandidates(s.DB.ORM.WithContext(ctx)).Where("c.id=?", id).Limit(1).Find(&task)
	if r.Error != nil || r.RowsAffected != 1 {
		return "", r.Error
	}
	return s.lookupGatewayMediaReceipt(ctx, newapi.ReceiptWindow{}, task)
}

func (s *Service) lookupGatewayMediaReceipt(
	ctx context.Context, window newapi.ReceiptWindow, task Task,
) (string, error) {
	claimed, err := s.claimGatewayMediaReceipt(ctx, task.ID)
	if err != nil || !claimed {
		return "cooldown", err
	}
	var saved runtimeSnapshot
	if err := s.Models.OpenExecution(task.ID, task.EncryptedRuntime, &saved); err != nil {
		return "", err
	}
	p := saved.Protocol
	id := gatewayReceiptID(task, p)
	if !newapi.ValidRequestID(id) {
		return "unsupported", nil
	}
	client, err := s.Gateway.Bound(saved.BaseURL, saved.APIKey, saved.Headers)
	if err != nil {
		return "unsupported", nil
	}
	receiptCtx := s.Models.TrackUpstreamRequests(ctx, "media:"+task.ID, task.RouteAttempt)
	r, err := window.Lookup(receiptCtx, client, id, task.UpstreamModel)
	if err != nil {
		return "unavailable", nil
	}
	if r == nil {
		return "not_found", nil
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var live Task
		query := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select(
			"id", "status", "connection_id", "route_attempt", "upstream_model",
			"upstream_task_id", "gateway_request_id")
		err := query.Take(&live, "id=?", task.ID).Error
		if err != nil {
			return err
		}
		if live.RouteAttempt != task.RouteAttempt || live.ConnectionID != task.ConnectionID ||
			live.UpstreamModel != task.UpstreamModel || live.UpstreamTaskID != task.UpstreamTaskID ||
			live.GatewayRequestID != task.GatewayRequestID {
			return credits.ErrConflict
		}
		business := "media:" + task.ID
		// The same upstream request ID on one connection cannot pay for two tasks.
		var duplicate bool
		err = tx.Raw(`SELECT EXISTS (SELECT FROM image_tasks WHERE connection_id=?
 AND (gateway_request_id=? OR (new_api_receipts AND gateway_request_id='' AND upstream_task_id=?)) AND id<>?
 UNION ALL SELECT FROM model_route_attempts WHERE connection_id=? AND upstream_request_id=?
 AND (business_id,attempt)<>(?,?))`,
			task.ConnectionID, id, id, task.ID, task.ConnectionID, id, business, task.RouteAttempt).
			Scan(&duplicate).Error
		if err != nil {
			return err
		}
		if duplicate || strings.TrimSpace(task.UpstreamModel) == "" {
			return credits.ErrConflict
		}
		archived := live.Status == "succeeded"
		return credits.ApplyGatewayMediaReceiptTx(tx, business, task.RouteAttempt, archived, r.Receipt())
	})
	if err != nil {
		return "unavailable", err
	}
	return "matched", err
}

func (s *Service) claimGatewayMediaReceipt(ctx context.Context, id string) (bool, error) {
	result := s.DB.ORM.WithContext(ctx).Model(&Task{}).Where("id=? AND gateway_receipt_check_at<=now()", id).
		UpdateColumn("gateway_receipt_check_at", gorm.Expr("now()+interval '10 minutes'"))
	return result.RowsAffected == 1, result.Error
}

func gatewayReceiptID(task Task, protocol *models.MediaProtocol) string {
	if task.Synchronous {
		return task.UpstreamTaskID
	}
	if protocol == nil || protocol.Manifest == nil {
		return ""
	}
	if protocol.Manifest.GatewayReceiptIDPath != "" {
		return task.GatewayRequestID
	}
	if protocol.Manifest.GatewayReceiptUsesTaskID {
		return task.UpstreamTaskID
	}
	return ""
}

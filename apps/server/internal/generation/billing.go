package generation

import (
	"context"
	"encoding/json"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func (s *Service) beginMediaBillingTx(
	tx *gorm.DB, task Task, in Input, operation *imageOperationSnapshot,
	protocol *models.MediaProtocol, route storefront.RouteSelection,
) error {
	if in.LegacyBilling {
		return nil
	}
	route.UpstreamModel = task.UpstreamModel
	action, priceParams := "generation", in.Parameters
	if operation != nil {
		action = operation.Input.Kind
		_, priceParams = operationProtocol(*protocol, in.Parameters, operation)
	}
	_, err := credits.BeginExecutionTx(tx, credits.ExecutionInput{
		ConfirmedQuoteID: in.QuoteID, InputAssetIDs: in.InputAssetIDs, Route: route,
		BusinessID: "media:" + task.ID, ParentBusinessID: in.ParentChargeID,
		ScopeID: task.ScopeID, ActorID: task.UserID, ModelID: task.ModelID, ModelName: task.ModelName,
		TemplateRevision: task.TemplateRevision, InputHash: task.RequestHash, Kind: task.Kind,
		Action: action, Parameters: priceParams, Prompt: in.Prompt, HasReferenceVideo: len(in.InputVideoAssetIDs) > 0,
		ReferenceImages: len(in.InputAssetIDs), InputVideoAssetIDs: in.InputVideoAssetIDs,
		InputAudioAssetIDs: in.InputAudioAssetIDs, Storage: s.Storage,
	})
	return err
}

func insertGenerationAsset(tx *gorm.DB, asset Asset, kind string, durationMS int64) error {
	table := "image_assets"
	if kind == "video" {
		table = "video_assets"
	}
	if err := tx.Table(table).Clauses(clause.OnConflict{DoNothing: true}).Create(&asset).Error; err != nil {
		return err
	}
	if kind != "video" || durationMS == 0 {
		return nil
	}
	return tx.Table(table).Where("id = ? AND duration_ms = 0", asset.ID).UpdateColumn("duration_ms", durationMS).Error
}

func (s *Service) markBilling(ctx context.Context, task Task, outcome, reason string) error {
	if task.BillingProtocol == 0 {
		return nil
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error { return credits.AdvanceExecutionTx(tx, "media:"+task.ID, outcome, reason, nil) })
}

func (s *Service) recordMediaResult(
	ctx context.Context, task Task, conn models.RuntimeConnection, result *apimart.Task,
) error {
	if task.BillingProtocol == 0 {
		return nil
	}
	business := "media:" + task.ID
	usage, err := s.readMediaUsage(ctx, task, conn, result)
	if err != nil {
		return err
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := credits.RecordSupplierBillTx(tx, business, result.Bill); err != nil {
			return err
		}
		return credits.AdvanceExecutionTx(tx, business, "succeeded", "", usage)
	})
}

func (s *Service) readMediaUsage(
	ctx context.Context, task Task, conn models.RuntimeConnection, result *apimart.Task,
) (json.RawMessage, error) {
	if task.BillingProtocol == 0 {
		return nil, nil
	}
	taskUsage := credits.SanitizeUsage(result.Usage)
	if !models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
		return taskUsage, nil
	}
	var charge credits.ExecutionCharge
	query := s.DB.ORM.WithContext(ctx).Select("pricing_status", "price_snapshot").
		Where("business_id=?", "media:"+task.ID)
	if err := query.First(&charge).Error; err != nil {
		return nil, err
	}
	var frozen credits.PriceSnapshot
	if err := json.Unmarshal([]byte(charge.PriceSnapshotJSON), &frozen); err != nil {
		return nil, err
	}
	if frozen.Settlement == credits.APIMartBilledUSD && result.Bill != nil {
		return taskUsage, nil
	}
	needsUsage := charge.PricingStatus == "metered" || frozen.Supplier != nil && frozen.Supplier.Unit == "token"
	if !needsUsage && (!result.InputBilled || result.Bill != nil) {
		return taskUsage, nil
	}
	validBilledOutput := false
	if frozen.Settlement == credits.APIMartBilledTokens {
		var usage struct {
			BilledTokens int64 `json:"completion_tokens"`
		}
		if json.Unmarshal(result.Usage, &usage) == nil && usage.BilledTokens > 0 {
			validBilledOutput = true
			if result.Bill != nil {
				return taskUsage, nil
			}
		}
	}
	bill, tokens := s.Upstream.ReadBill(ctx, conn, task.UpstreamTaskID)
	if bill != nil {
		result.Bill = bill
	}
	if len(tokens) == 0 || validBilledOutput {
		return taskUsage, nil
	}
	return mergeAccountUsage(tokens, taskUsage)
}
func mergeAccountUsage(tokens, taskUsage json.RawMessage) (json.RawMessage, error) {
	// Account token details must not discard the task-specific receipt fields.
	var account, taskFields map[string]json.RawMessage
	if json.Unmarshal(tokens, &account) == nil && account != nil && json.Unmarshal(taskUsage, &taskFields) == nil {
		for k, v := range taskFields {
			if _, ok := account[k]; !ok || k == "_meters" {
				account[k] = v
			}
		}
		return json.Marshal(account)
	}
	return taskUsage, nil
}
func projectTaskBilling(tx *gorm.DB, tasks []Task) error {
	ids := []string{}
	for _, t := range tasks {
		ids = append(ids, "media:"+t.ID)
	}
	rows, e := credits.ProjectExecutionsTx(tx, ids)
	if e != nil {
		return e
	}
	for i := range tasks {
		r, ok := rows["media:"+tasks[i].ID]
		if !ok {
			if tasks[i].BillingProtocol != 0 {
				return credits.ErrLedger
			}
			r = credits.LegacyReceipt()
		}
		tasks[i].Billing = &r
	}
	return nil
}

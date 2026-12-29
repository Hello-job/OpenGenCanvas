package agent

import (
	"context"
	"encoding/json"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/scope"
	"strconv"
	"time"
)

func memoryBusiness(c memoryCall) string {
	return "memory:" + c.OperationID + ":" + strconv.FormatInt(c.ID, 10)
}
func beginMemoryBillingTx(tx *gorm.DB, r Run, m memorySnapshot, c memoryCall, inputHash string) error {
	if r.BillingProtocol == 0 {
		return nil
	}
	model, revision, action := m.Setting.ExtractionModelID, m.ExtractionRevision, "memory_extraction"
	frozen := m.ExtractionPrice
	if frozen != nil && !m.Microcredits {
		raw, err := json.Marshal(frozen)
		if err != nil {
			return err
		}
		var converted string
		if err := tx.Raw("SELECT credit_migrate_milli(?::jsonb,'snapshot')::text", string(raw)).
			Scan(&converted).Error; err != nil {
			return err
		}
		frozen = &credits.PriceSnapshot{}
		if err := json.Unmarshal([]byte(converted), frozen); err != nil {
			return err
		}
	}
	var inputLimit, outputLimit int64
	if c.Kind != "embedding" && m.ExtractionConfig.ContextWindow != nil && m.ExtractionConfig.MaxOutputTokens != nil {
		inputLimit = int64(*m.ExtractionConfig.ContextWindow)
		outputLimit = int64(min(4096, *m.ExtractionConfig.MaxOutputTokens))
	}
	if c.Kind == "embedding" {
		model, revision, action = "", m.Setting.EmbeddingModel, "embedding"
		var err error
		frozen, err = credits.EmbeddingPriceTx(tx, r.UserID, m.Setting.EmbeddingConnectionID, revision,
			m.Setting.EmbeddingCurrency, m.Setting.EmbeddingCost)
		if err != nil {
			return err
		}
		model = "embedding:" + m.Setting.EmbeddingConnectionID
	}
	kind := "memory"
	if c.Kind != "embedding" {
		budget, err := credits.BudgetEnforcedTx(tx, "run:"+runBudgetID(r))
		if err != nil {
			return err
		}
		// Keep the personal scope. A team envelope cannot authorize a personal debit.
		// The normal leaf check enforces scope, remaining calls and remaining funds.
		if budget {
			kind = "agent_model"
		}
	}
	_, e := credits.BeginExecutionTx(tx, credits.ExecutionInput{
		BusinessID: memoryBusiness(c), ParentBusinessID: "run:" + runBudgetID(r),
		ScopeID: scope.PersonalID(r.UserID), ActorID: r.UserID, ModelID: model, ModelName: action,
		TemplateRevision: revision, InputHash: inputHash, Kind: kind, Action: action, Frozen: frozen,
		InputLimit: inputLimit, OutputLimit: outputLimit,
	})
	return e
}
func (s *Service) finishMemoryBilling(
	ctx context.Context, r Run, c memoryCall, conn memoryConnection, receipt modelBillingReceipt,
) error {
	if r.BillingProtocol == 0 {
		return nil
	}
	bill, usage := s.readChatBill(ctx, conn.BaseURL, conn.APIKey, conn.Headers, receipt.requestID)
	if string(receipt.usage) == "{}" && receipt.outcome == "settled" && len(usage) > 0 {
		receipt.usage = usage
	}
	return s.advanceMemoryBilling(ctx, r, c, receipt.outcome, receipt.usage, bill)
}

func (s *Service) advanceMemoryBilling(
	ctx context.Context, r Run, c memoryCall, outcome string, usage json.RawMessage, bill *metering.Receipt,
) error {
	if r.BillingProtocol == 0 {
		return nil
	}
	final, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return s.DB.ORM.WithContext(final).Transaction(func(tx *gorm.DB) error {
		if err := credits.RecordSupplierBillTx(tx, memoryBusiness(c), bill); err != nil {
			return err
		}
		return credits.AdvanceExecutionTx(tx, memoryBusiness(c), outcome, "memory_"+outcome, usage)
	})
}
func settleMemoryBillingTx(tx *gorm.DB, r Run) error {
	if r.BillingProtocol == 0 {
		return nil
	}
	var calls []memoryCall
	if e := tx.Table("agent_memory_calls c").Select("c.*").Joins("JOIN agent_memory_operations o ON o.id=c.operation_id").Where("o.run_id=?", r.ID).Find(&calls).Error; e != nil {
		return e
	}
	for _, call := range calls {
		outcome := "uncertain"
		if call.Status == "completed" {
			outcome = "settled"
		} else if call.Status == "rejected" {
			outcome = "rejected"
		}
		if e := credits.AdvanceExecutionTx(tx, memoryBusiness(call), outcome, "memory_recovery", call.Usage); e != nil {
			return e
		}
	}
	return nil
}

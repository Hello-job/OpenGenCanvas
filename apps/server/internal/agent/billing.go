package agent

import (
	"context"
	"encoding/json"
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"

	"strconv"
	"time"
)

func modelBusiness(step Step) string {
	return "model:" + step.RunID + ":" + strconv.FormatInt(step.ID, 10)
}
func (s *Service) beginModelBilling(tx *gorm.DB, r Run, snap snapshot, step *Step, compact bool) error {
	if r.BillingProtocol == 0 {
		return nil
	}
	frozen, e := credits.FrozenExecutionTx(tx, "run:"+runBudgetID(r))
	if e != nil {
		return e
	}
	action := "inference"
	if compact {
		action = "compaction"
	}
	c,
		e := credits.BeginExecutionTx(tx,
		credits.ExecutionInput{BusinessID: modelBusiness(*step),
			ParentBusinessID: "run:" + runBudgetID(r),
			ScopeID:          runChargeScope(r.UserID, snap),
			ActorID:          r.UserID,
			ModelID:          snap.Model.ID,
			ModelName:        snap.Model.Name,
			TemplateRevision: snap.Model.Revision,
			InputHash:        step.InputHash,
			Kind:             "agent_model",
			Action:           action,
			Parameters:       map[string]any{},
			InputLimit:       int64(*snap.Config.ContextWindow), OutputLimit: int64(outputLimit(snap)),
			Frozen: &frozen})
	if e != nil {
		return e
	}
	receipt := credits.ReceiptFor(c)
	step.Billing = &receipt
	return nil
}

type modelBillingReceipt struct {
	outcome   string
	requestID string
	usage     json.RawMessage
}

func (s *Service) finishModelBilling(
	ctx context.Context, r Run, step Step, snap snapshot, receipt modelBillingReceipt, dispatchErr error,
) error {
	if r.BillingProtocol == 0 {
		return nil
	}
	reason := ""
	if dispatchErr != nil {
		reason = "agent_result_unconfirmed"
	}
	bill, usage := s.modelBill(ctx, snap, receipt.requestID)
	if len(receipt.usage) == 0 && receipt.outcome == "settled" {
		receipt.usage = usage
	}
	return s.advanceModelBilling(ctx, r, step, receipt.outcome, reason, receipt.usage, bill)
}

func (s *Service) readChatBill(
	ctx context.Context, baseURL, key string, headers map[string]string, id string,
) (*metering.Receipt, json.RawMessage) {
	client := apimart.Client{HTTP: s.Client}
	return client.ReadBill(context.WithoutCancel(ctx), models.RuntimeConnection{
		BaseURL: baseURL, Provider: "openai-compatible", APIKey: key, Headers: headers,
	}, id)
}

func (s *Service) advanceModelBilling(
	ctx context.Context, r Run, step Step, outcome, reason string, usage json.RawMessage, bill *metering.Receipt,
) error {
	if r.BillingProtocol == 0 {
		return nil
	}
	final, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return s.DB.ORM.WithContext(final).Transaction(func(tx *gorm.DB) error {
		// Preserve a confirmed provider receipt even after stop/recovery finalized the
		// application run. This lock shares the run -> charge ordering of finishTx.
		var current Run
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, "id=?", r.ID).Error; e != nil {
			return e
		}
		if outcome == "sent" && (!active(current) || current.StopRequested) {
			return errors.New("agent_stopped")
		}
		if err := credits.RecordSupplierBillTx(tx, modelBusiness(step), bill); err != nil {
			return err
		}
		if e := credits.AdvanceExecutionTx(tx, modelBusiness(step), outcome, reason, usage); e != nil {
			return e
		}
		if outcome != "sent" {
			status := map[string]string{"settled": "succeeded", "rejected": "rejected",
				"uncertain": "uncertain", "failed": "failed"}[outcome]
			if status != "" {
				if err := tx.Model(&models.RouteAttempt{}).
					Where("business_id=? AND connection_id=? AND status IN ?", modelBusiness(step), r.ConnectionID,
						[]string{"submitting", "uncertain"}).
					Updates(map[string]any{"status": status, "reason": reason}).Error; err != nil {
					return err
				}
			}
		}
		if !active(current) || current.ParentRunID != nil {
			return credits.RefreshUncertainBudgetTx(tx, "run:"+runBudgetID(r))
		}
		return nil
	})
}
func projectRunBilling(tx *gorm.DB, r *Run, steps []Step) error {
	ids := []string{"run:" + runBudgetID(*r)}
	for _, step := range steps {
		if step.Kind == "model" {
			ids = append(ids, modelBusiness(step))
		}
	}
	rows, e := credits.ProjectExecutionsTx(tx, ids)
	if e != nil {
		return e
	}
	receipt, ok := rows["run:"+runBudgetID(*r)]
	if !ok {
		if r.BillingProtocol > 0 {
			return credits.ErrLedger
		}
		receipt = credits.LegacyReceipt()
	}
	r.Billing = &receipt
	for i := range steps {
		if steps[i].Kind != "model" {
			continue
		}
		receipt, ok := rows[modelBusiness(steps[i])]
		if !ok {
			if r.BillingProtocol > 0 {
				return credits.ErrLedger
			}
			receipt = credits.LegacyReceipt()
		}
		steps[i].Billing = &receipt
	}
	return nil
}

func settleRunModelBillingTx(tx *gorm.DB, r Run) error {
	if r.BillingProtocol == 0 {
		return nil
	}
	var steps []Step
	if e := tx.Where("run_id=? AND kind='model'", r.ID).Order("id").Find(&steps).Error; e != nil {
		return e
	}
	for _, step := range steps {
		disposition := "uncertain"
		if step.Status == "completed" || step.Status == "received" || step.ErrorCode == "agent_output_limit" {
			disposition = "settled"
		} else if step.Status == "rejected" {
			disposition = "rejected"
		}
		if e := credits.AdvanceExecutionTx(tx, modelBusiness(step), disposition, step.ErrorCode, step.Usage); e != nil {
			return e
		}
	}
	return nil
}

package credits

import (
	"encoding/json"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

// The immutable snapshot distinguishes new conversations from runs accepted
// with an actual wallet reservation, even across deployments or price changes.
func (c ExecutionCharge) payPerUse() bool {
	if !enforced(c.Mode) || (c.Kind != "agent_model" && !c.IsBudget) {
		return false
	}
	var terms struct {
		PayPerUse bool `json:"payPerUse"`
	}
	return json.Unmarshal([]byte(c.PriceSnapshotJSON), &terms) == nil && terms.PayPerUse
}

// A paid metered call requires a positive balance. Its context-window ceiling
// is a pricing safeguard, not a prediction of the tokens this message will use.
func callMinimum(ceiling int64, rule *Rule) int64 {
	if rule != nil && (rule.Unit == "token" || rule.Program != nil && rule.Program.Metered() ||
		rule.Settlement == GatewaySettlement && rule.GatewayFixedRate == "") {
		return min(ceiling, 1)
	}
	return ceiling
}

func checkConversationFunds(tx *gorm.DB, c ExecutionCharge, minimum int64) error {
	if c.ScopeID != scope.PersonalID(c.ActorID) {
		return ErrForbidden
	}
	if _, err := scope.Resolve(tx, c.ActorID, c.ScopeID, scope.Write); err != nil {
		return err
	}
	if minimum == 0 {
		return nil
	}
	if err := lock(tx, c.ScopeID); err != nil {
		return err
	}
	if c.IsBudget {
		if err := collectPendingUsage(tx, c); err != nil {
			return err
		}
	}
	// Concurrent dispatches must not all rely on the same balance. Only live
	// calls count here, never queued turns or the rest of a turn's allowance.
	var funds struct{ Funded, Ready bool }
	err := tx.Raw(`SELECT a.available >= ? AND COUNT(*) FILTER (WHERE c.state='uncertain')=0 AS funded,
		a.available - ? >= COALESCE(SUM(c.amount) FILTER (WHERE c.state='reserved'),0) AS ready
		FROM credit_accounts a LEFT JOIN credit_execution_charges c ON c.scope_id=a.scope_id
		  AND c.kind='agent_model' AND c.mode='enforced' AND c.price_snapshot->>'payPerUse'='true'
		  AND (c.state='reserved' OR (c.state='uncertain' AND c.reason=?))
		WHERE a.scope_id=? AND a.member_id='' GROUP BY a.available`,
		minimum, minimum, ErrFunds.Error(), c.ScopeID).Scan(&funds).Error
	if err != nil {
		return err
	}
	if !funds.Funded {
		return ErrFunds
	}
	if !funds.Ready {
		return ErrConversationBusy
	}
	return nil
}

// A later paid turn can settle an earlier confirmed receipt after a top-up.
// Never replay a provider call or infer costs for unknown provider outcomes.
// The caller owns the wallet lock. Rejected admissions roll back the debit.
func collectPendingUsage(tx *gorm.DB, root ExecutionCharge) error {
	var pending []ExecutionCharge
	err := tx.Where("scope_id=? AND actor_id=? AND kind='agent_model' AND mode='enforced'", root.ScopeID, root.ActorID).
		Where("state='uncertain' AND reason=? AND upstream_state='succeeded'", ErrFunds.Error()).
		Where("price_snapshot->>'payPerUse'='true'").Order("created_at,id").Find(&pending).Error
	if err != nil {
		return err
	}
	for _, call := range pending {
		if call.ParentBusinessID == nil {
			return ErrLedger
		}
		if err := AdvanceExecutionTx(tx, call.BusinessID, "settled", "payment_recovered", nil); err != nil {
			return err
		}
		if err := RefreshUncertainBudgetTx(tx, *call.ParentBusinessID); err != nil {
			return err
		}
	}
	return nil
}

// Both provider receipts and manual reconciliation go through updateExecution
// while holding the scope and charge locks. The root is only a summary.
func settleConversationCall(tx *gorm.DB, c ExecutionCharge) error {
	if c.IsBudget || c.State != "settled" {
		return nil
	}
	if c.Consumed == nil || c.ParentBusinessID == nil || c.ScopeID != scope.PersonalID(c.ActorID) {
		return ErrLedger
	}
	if *c.Consumed == 0 {
		return nil
	}
	st, err := state(tx, c.ScopeID)
	if err != nil {
		return err
	}
	a, err := account(tx, c.ScopeID, "")
	if err != nil {
		return err
	}
	_, err = operation(tx, &st, c.ActorID, "conversation:"+c.ID, digest([]any{c.BusinessID, *c.Consumed}),
		"settle", "Agent 对话结算", Entry{AccountID: a.ID, AvailableDelta: -*c.Consumed})
	return err
}

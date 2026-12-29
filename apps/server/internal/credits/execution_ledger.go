package credits

import (
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
)

func billingModeForExecution(tx *gorm.DB, in ExecutionInput, frozen *PriceSnapshot) (string, error) {
	frozen.PayPerUse = false
	// Administrator trials are explicitly funded from a personal wallet, even in customer shadow mode.
	if models.AuthorizedTrial(tx.Statement.Context, in.ActorID, in.ModelID) {
		if in.ScopeID != scope.PersonalID(in.ActorID) || in.ParentBusinessID != "" {
			return "", ErrForbidden
		}
		return platform.CreditBillingEnforced, nil
	}
	if in.ParentBusinessID == "" {
		setting, err := platform.Read(tx)
		frozen.PayPerUse = in.PayPerUse && in.Kind == "agent" && in.BudgetCalls > 0 &&
			in.ScopeID == scope.PersonalID(in.ActorID) && enforced(setting.Policy.CreditBillingMode)
		return setting.Policy.CreditBillingMode, err
	}
	var parent ExecutionCharge
	if err := tx.First(&parent, "business_id=?", in.ParentBusinessID).Error; err != nil {
		return "", err
	}
	if !parent.IsBudget || parent.ActorID != in.ActorID || parent.Mode == "legacy_exempt" {
		return "", ErrLedger
	}
	// Includes delegated calls and memory extraction, even when they use a different price.
	frozen.PayPerUse = in.Kind == "agent_model" && parent.payPerUse()
	// Embedding has no billable model contract. Its usage is still recorded.
	if in.Kind == "memory" && in.Action == "embedding" {
		return platform.CreditBillingShadow, nil
	}
	return parent.Mode, nil
}

func enforced(mode string) bool { return mode == platform.CreditBillingEnforced }

func reserveExecutionTx(tx *gorm.DB, c ExecutionCharge, quote Quote, frozen PriceSnapshot, in ExecutionInput) error {
	if !enforced(c.Mode) {
		return nil
	}
	if c.Amount == nil || c.QuoteID == nil {
		return ErrPricing
	}
	if c.Kind == "agent_model" {
		return checkExecutionBudget(tx, c)
	}
	if frozen.PayPerUse {
		first, err := firstCallCost(frozen, in)
		if err != nil {
			return err
		}
		return checkConversationFunds(tx, c, callMinimum(first, selectPriceRule(*frozen.Price, nil, "inference")))
	}
	if c.ParentBusinessID != nil {
		parent, err := lockedExecution(tx, *c.ParentBusinessID)
		if err != nil {
			return err
		}
		if err = applyRunLimit(tx, parent, c); err != nil {
			return err
		}
	}
	if quote.Amount == 0 {
		return nil
	}
	_, err := reserveQuoteTx(tx, quote, c.BusinessID, false)
	return err
}

// The root lock serializes calls, including delegated runs and memory extraction.
func checkExecutionBudget(tx *gorm.DB, c ExecutionCharge) error {
	if c.ParentBusinessID == nil {
		return ErrLedger
	}
	parent, err := lockedExecution(tx, *c.ParentBusinessID)
	if err != nil {
		return err
	}
	if !parent.IsBudget || !enforced(parent.Mode) || parent.ScopeID != c.ScopeID ||
		parent.ActorID != c.ActorID || parent.Amount == nil || parent.QuoteID == nil {
		return ErrLedger
	}
	if parent.State != "reserved" {
		return ErrConflict
	}
	var quote Quote
	if err := tx.Select("quantity").First(&quote, "id=?", *parent.QuoteID).Error; err != nil {
		return err
	}
	payPerUse := parent.payPerUse()
	sum := "SUM(amount)"
	if payPerUse {
		sum = "SUM(CASE WHEN state IN ('settled','released') THEN consumed ELSE amount END)"
	}
	var used struct{ Amount, Calls int64 }
	if err := tx.Model(&ExecutionCharge{}).Where("parent_business_id=? AND kind='agent_model'", parent.BusinessID).
		Select("COALESCE(" + sum + ",0) AS amount, COUNT(*) AS calls").Scan(&used).Error; err != nil {
		return err
	}
	if used.Calls >= quote.Quantity {
		return ErrFunds
	}
	if payPerUse {
		if err := applyRunLimit(tx, parent, c); err != nil {
			return err
		}
		if *c.Amount > *parent.Amount-used.Amount {
			return ErrRunLimit
		}
		minimum := *c.Amount
		if c.PricingStatus == "metered" {
			minimum = min(minimum, 1)
		}
		return checkConversationFunds(tx, c, minimum)
	}
	if parent.RunLimit != nil {
		return applyRunLimit(tx, parent, c)
	}
	if *c.Amount > *parent.Amount-used.Amount {
		return ErrFunds
	}
	return nil
}

func updateExecutionLedger(tx *gorm.DB, c ExecutionCharge) error {
	if c.payPerUse() {
		return settleConversationCall(tx, c)
	}
	if !enforced(c.Mode) || c.Kind == "agent_model" {
		return nil
	}
	if c.Amount == nil {
		return ErrLedger
	}
	if *c.Amount == 0 {
		return nil
	}
	switch c.State {
	case "uncertain":
		return MarkUncertainTx(tx, c.BusinessID)
	case "settled", "released":
		if c.Consumed == nil {
			return ErrLedger
		}
		_, err := ResolveTx(tx, c.BusinessID, *c.Consumed)
		return err
	}
	return nil
}

// BudgetEnforcedTx uses the accepted run's mode, independent of later policy changes.
func BudgetEnforcedTx(tx *gorm.DB, business string) (bool, error) {
	var parent ExecutionCharge
	if err := tx.Select("mode", "is_budget").First(&parent, "business_id=?", business).Error; err != nil {
		return false, err
	}
	if !parent.IsBudget {
		return false, ErrLedger
	}
	return enforced(parent.Mode), nil
}

package credits

import (
	"gorm.io/gorm"
	"openmera.local/server/internal/models"
	"openmera.local/server/internal/platform"
	"openmera.local/server/internal/scope"
)

func billingModeForExecution(tx *gorm.DB, in ExecutionInput) (string, error) {
	// Administrator trials are explicitly funded from a personal wallet, even in customer shadow mode.
	if models.AuthorizedTrial(tx.Statement.Context, in.ActorID, in.ModelID) {
		if in.ScopeID != scope.PersonalID(in.ActorID) || in.ParentBusinessID != "" {
			return "", ErrForbidden
		}
		return platform.CreditBillingEnforced, nil
	}
	if in.ParentBusinessID == "" {
		setting, err := platform.Read(tx)
		return setting.Policy.CreditBillingMode, err
	}
	var parent ExecutionCharge
	if err := tx.First(&parent, "business_id=?", in.ParentBusinessID).Error; err != nil {
		return "", err
	}
	if !parent.IsBudget || parent.ActorID != in.ActorID || parent.Mode == "legacy_exempt" {
		return "", ErrLedger
	}
	// Embedding has no billable model contract. Its usage is still recorded.
	if in.Kind == "memory" && in.Action == "embedding" {
		return platform.CreditBillingShadow, nil
	}
	return parent.Mode, nil
}

func enforced(mode string) bool { return mode == platform.CreditBillingEnforced }

func reserveExecutionTx(tx *gorm.DB, c ExecutionCharge, quote Quote) error {
	if !enforced(c.Mode) {
		return nil
	}
	if c.Amount == nil || c.QuoteID == nil {
		return ErrPricing
	}
	if c.Kind == "agent_model" {
		return checkExecutionBudget(tx, c)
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

// Inference leaves draw on the root's reservation, including delegated runs.
// Hold the ledger and root locks until the new leaf is committed.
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
	var used struct{ Amount, Calls int64 }
	if err := tx.Model(&ExecutionCharge{}).Where("parent_business_id=? AND kind='agent_model'", parent.BusinessID).
		Select("COALESCE(SUM(amount),0) AS amount, COUNT(*) AS calls").Scan(&used).Error; err != nil {
		return err
	}
	if used.Calls >= quote.Quantity {
		return ErrFunds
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

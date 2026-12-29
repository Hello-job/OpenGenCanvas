package credits

import (
	"errors"
	"strconv"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

var ErrRunLimit = errors.New("credit_run_limit")

// ReadRunLimitTx is shared by preview and admission. Replays resolve their original run first.
func ReadRunLimitTx(tx *gorm.DB, user string) (string, error) {
	var row struct{ RunLimit string }
	err := tx.Table("users").Select("COALESCE(agent_run_limit::text, '') AS run_limit").
		Where("id=? AND NOT disabled", user).Take(&row).Error
	return row.RunLimit, err
}

func effectiveBudget(cost int64, limit *int64) int64 {
	if limit != nil {
		return min(cost, *limit)
	}
	return cost
}

func firstCallCost(frozen PriceSnapshot, in ExecutionInput) (int64, error) {
	if frozen.Price == nil {
		return 0, ErrPricing
	}
	r := selectPriceRule(*frozen.Price, in.Parameters, "inference")
	if r == nil {
		return 0, ErrPricing
	}
	return groupedCeiling(frozen, in, *r)
}

// A comparison value only. Prices, scope, limits and funds are checked again in the admission transaction.
func budgetPreview(in ExecutionInput, f PriceSnapshot, amount int64, mode string) string {
	return digest([]any{in.ActorID, in.ScopeID, in.ModelID, in.TemplateRevision, in.RunLimit,
		in.InputLimit, in.OutputLimit, in.BudgetCalls, in.Route.ChannelModelID, in.Route.ConnectionVersion,
		f.Price.ID, f.Sales, mode, amount})
}

// ParseRunLimit validates the same minor-unit value for settings and admission.
func ParseRunLimit(raw string) (*int64, error) {
	if raw == "" {
		return nil, nil
	}
	n, err := amount(raw, false)
	if err != nil || n == 0 {
		return nil, ErrInvalid
	}
	return &n, nil
}

// Under the ledger and root locks, account for delegated model calls once, and
// count every independent media order, including outstanding unknown outcomes.
func applyRunLimit(tx *gorm.DB, parent, c ExecutionCharge) error {
	if parent.RunLimit == nil {
		return nil
	}
	if parent.ActorID != c.ActorID || parent.ScopeID != c.ScopeID {
		return ErrForbidden
	}
	if parent.Amount == nil || c.Amount == nil {
		return ErrLedger
	}
	var totals []struct {
		Model bool
		Used  int64
	}
	err := tx.Model(&ExecutionCharge{}).Where("parent_business_id=? AND mode=?", parent.BusinessID, parent.Mode).
		Select("kind='agent_model' AS model, " +
			"SUM(CASE WHEN state IN ('settled','released') THEN consumed ELSE amount END) AS used").
		Group("kind='agent_model'").Scan(&totals).Error
	if err != nil {
		return err
	}
	var inference, media int64
	for _, t := range totals {
		if t.Model {
			inference = t.Used
		} else {
			media = t.Used
		}
	}
	if c.Kind == "agent_model" {
		inference += *c.Amount
	} else {
		media += *c.Amount
	}
	limit := *parent.RunLimit
	if inference > limit-media {
		return ErrRunLimit
	}
	if !parent.payPerUse() {
		if err := balanceRunHold(tx, parent, c, inference, limit-media); err != nil {
			return err
		}
	}
	if b, _ := tx.Statement.Context.Value(batchKey{}).(*approvalBatch); b != nil {
		b.runLimit = parent.RunLimit
		remaining := limit - media - inference
		b.remaining = &remaining
	}
	return nil
}

// Mutate the live hold and append balanced entries together. The accepted
// quote remains immutable. Released team funds follow the normal exit policy.
func resizeHold(tx *gorm.DB, c ExecutionCharge, target int64, key, reason string) error {
	r, st, err := accepted(tx, c.BusinessID)
	if err != nil {
		return err
	}
	if r.State != "reserved" || r.ActorID != c.ActorID || r.ScopeID != c.ScopeID || target < 0 {
		return ErrLedger
	}
	delta := target - r.Amount
	if delta == 0 {
		return nil
	}
	dest, err := releaseDestination(tx, r)
	if err != nil {
		return err
	}
	kind := "release"
	if delta > 0 {
		if _, err = scope.Resolve(tx, c.ActorID, c.ScopeID, scope.Write); err != nil {
			return err
		}
		if dest != r.AccountID {
			return ErrForbidden
		}
		kind = "reserve"
	}
	_, err = operation(tx, &st, c.ActorID, key, digest([]any{c.ID, key, target}), kind, reason,
		Entry{AccountID: r.AccountID, ReservedDelta: delta}, Entry{AccountID: dest, AvailableDelta: -delta})
	if err != nil {
		return err
	}
	return tx.Model(&r).Update("amount", target).Error
}

func minorText(n *int64) string {
	if n == nil {
		return ""
	}
	return strconv.FormatInt(*n, 10)
}

func balanceRunHold(tx *gorm.DB, parent, c ExecutionCharge, inference, room int64) error {
	if parent.State == "reserved" {
		if inference > *parent.Amount {
			return ErrRunLimit
		}
		// Lend only unused inference funds to a separately approved media order.
		// A later call can reclaim freed room within the original inference ceiling.
		if *parent.Amount > 0 {
			var r Reservation
			if err := tx.Select("amount").First(&r, "business_id=?", parent.BusinessID).Error; err != nil {
				return err
			}
			target := max(inference, min(r.Amount, room))
			if err := resizeHold(tx, parent, target, "run:"+c.ID, "整轮额度调整"); err != nil {
				return err
			}
		}
	} else if parent.State == "uncertain" {
		// A frozen wallet hold cannot be reassigned until the root is reconciled.
		var r Reservation
		if *parent.Amount == 0 {
			return nil
		}
		if err := tx.Select("amount").First(&r, "business_id=?", parent.BusinessID).Error; err != nil {
			return err
		}
		if r.Amount > room {
			return ErrRunLimit
		}
	}
	return nil
}

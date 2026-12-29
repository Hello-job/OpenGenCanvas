package credits

import (
	"context"
	"errors"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
)

type BatchReconcileItem struct {
	ID string `json:"id"`
	ReconcileInput
}

type BatchReconcileInput struct {
	Items   []BatchReconcileItem `json:"items"`
	Preview bool                 `json:"preview"`
}

type BatchReconcileResult struct {
	ID       string  `json:"id"`
	Consumed *string `json:"consumed,omitempty"`
	Error    string  `json:"error,omitempty"`
}

// ReconcileBatch deliberately commits eligible orders independently. Each
// item has its own stable mutation ID, version, evidence and amount.
func (s *Service) ReconcileBatch(
	ctx context.Context, actor string, in BatchReconcileInput,
) ([]BatchReconcileResult, error) {
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return nil, err
	}
	if len(in.Items) == 0 || len(in.Items) > 100 {
		return nil, ErrInvalid
	}
	ids, requests := map[string]bool{}, map[string]bool{}
	for _, item := range in.Items {
		if !validReconciliation(item.ID, item.ReconcileInput) || ids[item.ID] || requests[item.RequestID] {
			return nil, ErrInvalid
		}
		ids[item.ID], requests[item.RequestID] = true, true
	}
	out := make([]BatchReconcileResult, 0, len(in.Items))
	for _, item := range in.Items {
		var consumed *string
		var err error
		if in.Preview {
			consumed, err = previewReconciliation(tx, item)
		} else {
			var charge ExecutionView
			charge, err = s.Reconcile(ctx, actor, item.ID, item.ReconcileInput)
			consumed = charge.Consumed
		}
		out = append(out, BatchReconcileResult{ID: item.ID, Consumed: consumed, Error: batchReconcileError(err)})
	}
	return out, nil
}

func previewReconciliation(tx *gorm.DB, item BatchReconcileItem) (*string, error) {
	var c ExecutionCharge
	if err := tx.First(&c, "id=?", item.ID).Error; err != nil {
		return nil, err
	}
	if !canReconcile(c, item.Version) {
		return nil, ErrConflict
	}
	n, err := reconciliationAmount(&c, item.ReconcileInput)
	if err != nil {
		return nil, err
	}
	value := minorText(n)
	return &value, nil
}

func canReconcile(c ExecutionCharge, version int64) bool {
	return (c.Mode == platform.CreditBillingShadow || enforced(c.Mode)) &&
		!c.IsBudget && c.State == "uncertain" && c.Version == version
}

func batchReconcileError(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, ErrConflict):
		return "conflict"
	case errors.Is(err, ErrInvalid):
		return "invalid"
	case errors.Is(err, scope.ErrNotFound), errors.Is(err, gorm.ErrRecordNotFound):
		return "not_found"
	default:
		return "unavailable"
	}
}

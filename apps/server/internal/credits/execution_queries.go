package credits

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"math/big"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
	"strings"
	"time"
)

func (s *Service) Executions(ctx context.Context, actor, id, cursor, state string, asAdmin bool) (ExecutionPage, error) {
	return s.executions(ctx, actor, id, cursor, state, asAdmin, ReviewFilter{})
}

func (s *Service) OrdersByExecution(ctx context.Context, actor, id, cursor, state string) (ExecutionPage, error) {
	return s.executions(ctx, actor, id, cursor, state, false, ReviewFilter{Orders: true})
}

func (s *Service) executions(ctx context.Context, actor, id, cursor, state string,
	asAdmin bool, f ReviewFilter) (ExecutionPage, error) {
	out := ExecutionPage{Items: []ExecutionView{}}
	if len(cursor) > 300 {
		return out, ErrInvalid
	}
	switch state {
	case "", "reserved", "settled", "released", "uncertain", "legacy_exempt", "unpriced":
	default:
		return out, ErrInvalid
	}
	before, beforeID, err := executionCursor(cursor)
	if err != nil {
		return out, err
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		q, err := visibleExecutions(tx, actor, id, asAdmin)
		if err != nil {
			return err
		}
		now, err := dbNow(tx)
		if err != nil {
			return err
		}
		if asAdmin {
			q, err = filterReview(q, actor, f, now, &out)
			if err != nil {
				return err
			}
		}
		if f.Orders && !asAdmin {
			q = walletOrderQuery(q, state)
		} else {
			q = filterExecutionState(q, state)
		}
		if cursor != "" {
			q = q.Where("created_at<? OR (created_at=? AND id<?)", before, before, beforeID)
		}
		return out.loadPage(tx, q, actor, asAdmin, f, now)
	})
	return out, e
}

func (out *ExecutionPage) loadPage(tx, q *gorm.DB, actor string, asAdmin bool, f ReviewFilter, now time.Time) error {
	var rows []ExecutionCharge
	if e := q.Order("created_at DESC,id DESC").Limit(51).Find(&rows).Error; e != nil {
		return e
	}
	if len(rows) > 50 {
		last := rows[49]
		key := last.CreatedAt.UTC().Format(time.RFC3339Nano) + "|" + last.ID
		c := base64.RawURLEncoding.EncodeToString([]byte(key))
		out.NextCursor = &c
		rows = rows[:50]
	}
	attempts, err := executionAttempts(tx, rows, asAdmin)
	if err != nil {
		return err
	}
	for _, c := range rows {
		item := executionView(c, asAdmin)
		item.Attempts = attempts[c.BusinessID]
		out.Items = append(out.Items, item)
	}
	if f.Orders || asAdmin && f.Minutes > 0 {
		if err := attachOrderDetails(tx, out.Items, actor, asAdmin, now); err != nil {
			return err
		}
	}
	return attachReviews(tx, out.Items, now, asAdmin)
}

func visibleExecutions(tx *gorm.DB, actor, id string, asAdmin bool) (*gorm.DB, error) {
	if asAdmin {
		if err := admin(tx, actor); err != nil {
			return nil, err
		}
		if id == "" {
			return tx, nil
		}
		return tx.Where("scope_id=?", id), nil
	}
	p, err := scope.Resolve(tx, actor, id, scope.Read)
	if err != nil {
		return nil, err
	}
	q := tx.Where("scope_id=?", id)
	if p.Kind != "personal" && !p.Permissions.ManageMembers {
		q = q.Where("actor_id=?", actor)
	}
	return q, nil
}

func (s *Service) Reconcile(ctx context.Context, actor, id string, in ReconcileInput) (ExecutionView, error) {
	var out ExecutionView
	if !validReconciliation(id, in) {
		return out, ErrInvalid
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		c, err := lockReview(tx, actor, id, in.RequestID)
		if err != nil {
			return err
		}
		key := "reconcile:" + in.RequestID
		var previous ExecutionEvent
		e := tx.First(&previous, "actor_id=? AND event_key=?", actor, key).Error
		if e == nil {
			if previous.ChargeID != id || previous.RequestHash != digest(in) {
				return ErrConflict
			}
		} else {
			if !errors.Is(e, gorm.ErrRecordNotFound) {
				return e
			}
			if e := reconcileExecution(tx, &c, actor, key, in); e != nil {
				return e
			}
			if c.Kind == "agent_model" && c.ParentBusinessID != nil {
				if e := RefreshUncertainBudgetTx(tx, *c.ParentBusinessID); e != nil {
					return e
				}
			}
		}
		out = executionView(c, true)
		return nil
	})
	return out, e
}

func validReconciliation(id string, in ReconcileInput) bool {
	return validID(id) && validID(in.RequestID) && in.Version > 0 &&
		strings.TrimSpace(in.Reason) == in.Reason && len([]rune(in.Reason)) >= 1 &&
		len([]rune(in.Reason)) <= 200 && !strings.ContainsAny(in.Reason, "\x00\r\n") &&
		(in.Outcome == "settled" || in.Outcome == "released")
}

func executionView(c ExecutionCharge, asAdmin bool) ExecutionView {
	out := ExecutionView{
		Receipt: ReceiptFor(c), BusinessID: c.BusinessID, ParentBusinessID: c.ParentBusinessID,
		ScopeID: c.ScopeID, ActorID: c.ActorID, SourceMemberID: c.SourceMemberID, ModelName: c.ModelName,
		Kind: c.Kind, Action: c.Action, IsBudget: c.IsBudget, Version: c.Version, CreatedAt: c.CreatedAt,
	}
	if asAdmin {
		addAdminAccounting(c, &out)
	}
	return out
}

func addAdminAccounting(c ExecutionCharge, out *ExecutionView) {
	if c.SupplierBillJSON != nil {
		_ = json.Unmarshal([]byte(*c.SupplierBillJSON), &out.SupplierBill)
	}
	usage := readTokenUsage(c.Usage)
	if c.Action == "embedding" && usage.Input != nil && usage.Output == nil {
		var zero int64
		usage.Output = &zero
	}
	var frozen PriceSnapshot
	if json.Unmarshal([]byte(c.PriceSnapshotJSON), &frozen) == nil && frozen.Direct != nil {
		out.ChannelModelID = frozen.Direct.ChannelModelID
		out.ChannelName = frozen.Direct.ChannelName
		out.UpstreamModel = frozen.Direct.UpstreamModel
	}
	out.CostSource = "unknown"
	supplier := frozen.Supplier
	if frozen.Price != nil && supplier != nil {
		out.CostSource = "tariff"
		out.CostVersion = frozen.Price.Version
	}
	if c.ChannelSnapshotJSON != nil {
		var channel ChannelSnapshot
		if json.Unmarshal([]byte(*c.ChannelSnapshotJSON), &channel) == nil {
			out.ChannelModelID = channel.Route.ChannelModelID
			out.ChannelName = channel.Route.ChannelName
			out.UpstreamModel = channel.Route.UpstreamModel
			supplier = channel.Supplier
			out.CostSource, out.CostVersion = "unknown", 0
			if channel.Cost != nil {
				out.CostSource = "tariff"
				if channel.Route.ProcurementID != "" {
					out.CostSource = "procurement"
				}
				out.CostVersion = channel.Cost.Version
			}
		}
	}
	estimatedUsage := usage
	if c.UpstreamState == "succeeded" && frozen.VideoTokens != nil && usage.Output == nil {
		estimatedUsage = outputOnlyUsage(frozen.VideoTokens.FormulaTokens)
	}
	addSupplierEstimate(c, out, supplier, estimatedUsage)
	orderMargins(out, c, frozen.Valuation)
	if frozen.Sales != nil {
		out.SalesName = frozen.Sales.Name
		out.SalesVersion = frozen.Sales.Version
		out.SalesMultiplier = frozen.Sales.MultiplierBPS
		out.SalesModelMultiplier = frozen.Sales.ModelMultiplierBPS
		out.SalesEffectiveBPS = frozen.Sales.EffectiveBPS
		out.SalesPlatformBPS = frozen.Sales.PlatformBPS
		out.SalesPlatformVersion = frozen.Sales.PlatformVersion
		out.SalesPricingModelID = frozen.Sales.PricingModelID
	}
	if out.EstimatedMargin != nil && out.ReceiptMargin != nil {
		out.CostDifference = moneyText(new(big.Rat).Sub(out.ReceiptMargin.cost, out.EstimatedMargin.cost))
	}
	if usage.Input != nil || usage.Output != nil || usage.Total != nil || len(usage.Meters) > 0 {
		out.TokenUsage = &usage
	}
}

func reconcileExecution(tx *gorm.DB, c *ExecutionCharge, actor, key string, in ReconcileInput) error {
	if !canReconcile(*c, in.Version) {
		return ErrConflict
	}
	consumed, err := reconciliationAmount(c, in)
	if err != nil {
		return err
	}
	// A wallet decision cannot establish a provider outcome.
	c.State, c.Consumed, c.Reason = in.Outcome, consumed, "manually_reconciled"
	return updateExecution(tx, c, key, in.Reason, actor, digest(in), map[string]any{
		"state": c.State, "consumed": consumed, "reason": c.Reason,
	})
}

func reconciliationAmount(c *ExecutionCharge, in ReconcileInput) (*int64, error) {
	metered := c.PricingStatus == "metered"
	if in.Consumed != "" && ((!enforced(c.Mode) && !metered) || in.Outcome != "settled") {
		return nil, ErrInvalid
	}
	zero := int64(0)
	consumed := &zero
	if in.Outcome == "settled" {
		consumed = c.Amount
		if metered && in.Consumed == "" {
			return nil, ErrInvalid
		}
		if in.Consumed != "" {
			n, err := amount(in.Consumed, false)
			if err != nil || !metered && n == 0 || enforced(c.Mode) && (c.Amount == nil || n > *c.Amount) {
				return nil, ErrInvalid
			}
			consumed = &n
		}
	}
	return consumed, nil
}

func executionAttempts(tx *gorm.DB, rows []ExecutionCharge, asAdmin bool) (map[string][]models.RouteAttempt, error) {
	attempts := map[string][]models.RouteAttempt{}
	if asAdmin && len(rows) > 0 {
		ids := make([]string, 0, len(rows))
		for _, c := range rows {
			ids = append(ids, c.BusinessID)
		}
		var history []models.RouteAttempt
		if err := tx.Where("business_id IN ?", ids).Order("attempt").Find(&history).Error; err != nil {
			return nil, err
		}
		for _, a := range history {
			attempts[a.BusinessID] = append(attempts[a.BusinessID], a)
		}
	}
	return attempts, nil
}

func executionCursor(cursor string) (time.Time, string, error) {
	var before time.Time
	var beforeID string
	if cursor != "" {
		raw, e := base64.RawURLEncoding.DecodeString(cursor)
		if e != nil {
			return before, beforeID, ErrInvalid
		}
		parts := strings.SplitN(string(raw), "|", 2)
		if len(parts) != 2 || !validID(parts[1]) {
			return before, beforeID, ErrInvalid
		}
		before, e = time.Parse(time.RFC3339Nano, parts[0])
		if e != nil {
			return before, beforeID, ErrInvalid
		}
		beforeID = parts[1]
	}
	return before, beforeID, nil
}

func filterExecutionState(q *gorm.DB, state string) *gorm.DB {
	if state == "unpriced" {
		q = q.Where("pricing_status IN ?", []string{"unpriced", "unsupported"})
	} else if state != "" {
		q = q.Where("state=?", state)
	}
	return q
}

func addSupplierEstimate(c ExecutionCharge, out *ExecutionView, supplier *SupplierMeter, usage TokenUsage) {
	if c.Action == "embedding" && supplier != nil {
		out.CostSource = "memory"
	}
	if c.UpstreamState == "succeeded" || c.State == "settled" ||
		c.UpstreamState == "failed" && supplier != nil && supplier.Unit == "token" {
		out.SupplierEstimate = supplier.estimate(usage)
	}
}

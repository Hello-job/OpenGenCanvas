package credits

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/scope"
)

var ErrPayment = errors.New("payment_unconfirmed")

type CommerceOrder struct {
	RefundID    *string    `json:"refundId,omitempty" gorm:"->;-:migration"`
	ExpiresAt   time.Time  `json:"expiresAt"`
	StartedAt   *time.Time `json:"-"`
	CheckFailed bool       `json:"checkFailed"`

	ID           string     `json:"id"`
	RequestID    string     `json:"requestId"`
	ActorID      string     `json:"actorId"`
	ScopeID      string     `json:"scopeId"`
	Version      int64      `json:"version"`
	Channel      string     `json:"channel"`
	ProductID    string     `json:"productId"`
	Name         string     `json:"name"`
	AmountFen    int64      `json:"amountFen"`
	CreditsMinor int64      `json:"creditsMinor,string"`
	Status       string     `json:"status"`
	Trade        *string    `json:"trade,omitempty"`
	OperationID  *string    `json:"operationId,omitempty"`
	CreatedAt    time.Time  `json:"createdAt"`
	PaidAt       *time.Time `json:"paidAt,omitempty"`
	RefundedAt   *time.Time `json:"refundedAt,omitempty"`
	CheckedAt    *time.Time `json:"checkedAt,omitempty"`
}

type OrderInput struct {
	RequestID string `json:"requestId"`
	Channel   string `json:"channel"`
	ProductID string `json:"productId"`
	Version   int64  `json:"version"`
}

type CommerceRefund struct {
	ID          string
	OrderID     string
	ActorID     string
	Reason      string
	SentAt      *time.Time
	HoldID      *string
	OperationID *string
	Status      string
	CreatedAt   time.Time
}

type RefundInput struct {
	Uncredited bool   `json:"uncredited,omitempty"`
	RequestID  string `json:"requestId"`
	Reason     string `json:"reason"`
}

func (s *Service) CreateOrder(ctx context.Context, actor, wallet string, in OrderInput) (CommerceOrder, error) {
	var o CommerceOrder
	if !validID(in.RequestID) || !validID(in.ProductID) {
		return o, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := rechargeAccess(tx, actor, wallet); err != nil {
			return err
		}
		if err := lock(tx, "order:"+actor+":"+in.RequestID); err != nil {
			return err
		}
		err := tx.First(&o, "actor_id=? AND request_id=?", actor, in.RequestID).Error
		if err == nil {
			if o.Channel != in.Channel || o.ScopeID != wallet || o.ProductID != in.ProductID ||
				o.Version != in.Version {
				return ErrConflict
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if err := lock(tx, "commerce:settings"); err != nil {
			return err
		}
		cfg, err := currentCommerce(tx)
		if err != nil {
			return err
		}
		if !cfg.Policy.Enabled || !cfg.Policy.Gateway.merchant(in.Channel).Enabled || in.Version != cfg.Version {
			return ErrConflict
		}
		return createProductOrder(tx, &o, cfg, actor, wallet, in)
	})
	return o, err
}

func (s *Service) Orders(ctx context.Context, actor, wallet string, asAdmin bool, offset int,
	filter string) ([]CommerceOrder, error) {
	rows := []CommerceOrder{}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Model(&CommerceOrder{})
		if asAdmin {
			q = q.Select("commerce_orders.*, (SELECT id FROM commerce_refunds f WHERE f.order_id=commerce_orders.id " +
				"AND f.status='pending') AS refund_id")
			if err := admin(tx, actor); err != nil {
				return err
			}
		} else {
			if err := rechargeAccess(tx, actor, wallet); err != nil {
				return err
			}
			q = q.Where("scope_id=? AND actor_id=?", wallet, actor)
		}
		if filter != "" {
			q = q.Where("status=? OR id::text=? OR trade=?", filter, filter, filter)
		}
		return q.Order("created_at DESC,id").Limit(20).Offset(offset).Find(&rows).Error
	})
	return rows, err
}

func findOrder(tx *gorm.DB, id string, locked bool) (CommerceOrder, error) {
	var o CommerceOrder
	if !validID(id) {
		return o, ErrInvalid
	}
	if locked {
		tx = tx.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	err := tx.First(&o, "id=?", id).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = scope.ErrNotFound
	}
	return o, err
}

func (s *Service) ownOrder(ctx context.Context, actor, wallet, id string, asAdmin bool) (CommerceOrder, error) {
	var o CommerceOrder
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if asAdmin {
			if err := admin(tx, actor); err != nil {
				return err
			}
		} else if err := rechargeAccess(tx, actor, wallet); err != nil {
			return err
		}
		var err error
		o, err = findOrder(tx, id, false)
		if err != nil {
			return err
		}
		if !asAdmin && (o.ActorID != actor || o.ScopeID != wallet) {
			return scope.ErrNotFound
		}
		return nil
	})
	return o, err
}

type receipt struct {
	Order, Trade, Status string
	Fen                  int64
	At                   time.Time
}

// The signed receipt survives a rejected wallet entry. Never issue a second
// credit or debit after a refund has started, including late notifications.
func (s *Service) recordPayment(ctx context.Context, id string, r receipt) error {
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		o, err := findOrder(tx, id, true)
		if err != nil {
			return err
		}
		if r.Order != id {
			return ErrPayment
		}
		if r.Status == "closed" && o.Trade == nil {
			if o.Status == "closed" {
				return nil
			}
			if err = paymentEvent(tx, id, "", "closed", ""); err != nil {
				return err
			}
			return tx.Model(&o).Updates(map[string]any{"status": "closed", "qr": nil}).Error
		}
		if r.Status != "paid" || r.Fen != o.AmountFen || r.Trade == "" || len(r.Trade) > 128 || r.At.IsZero() {
			return ErrPayment
		}
		if o.Trade != nil {
			if *o.Trade != r.Trade {
				return ErrPayment
			}
			return nil
		}
		if err = paymentEvent(tx, id, "", "received", ""); err != nil {
			return err
		}
		return tx.Model(&o).Updates(map[string]any{"status": "received", "trade": r.Trade,
			"paid_at": r.At, "qr": nil}).Error
	})
	if err != nil || r.Status != "paid" {
		return err
	}
	return s.creditReceived(ctx, id)
}

func (s *Service) creditReceived(ctx context.Context, id string) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		o, err := findOrder(tx, id, true)
		if err != nil || o.Status != "received" {
			return err
		}
		op, err := postCommerce(tx, o.ActorID, o.ScopeID, "payment:"+id, "recharge", "充值 "+o.Name, o.CreditsMinor, 0)
		if err != nil {
			return err
		}
		if err = paymentEvent(tx, id, "", "credited", op.ID); err != nil {
			return err
		}
		return tx.Model(&o).Updates(map[string]any{"status": "paid", "operation_id": op.ID,
			"check_failed": false}).Error
	})
}

func (s *Service) Refund(ctx context.Context, actor, id string, in RefundInput) error {
	reason := strings.TrimSpace(in.Reason)
	if !validID(in.RequestID) || reason == "" || utf8.RuneCountInString(reason) > 80 {
		return ErrInvalid
	}
	var o CommerceOrder
	send := false
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		var err error
		o, err = findOrder(tx, id, true)
		if err != nil {
			return err
		}
		var prior CommerceRefund
		err = tx.First(&prior, "id=?", in.RequestID).Error
		if err == nil {
			if prior.ActorID != actor || prior.OrderID != id || prior.Reason != reason ||
				(prior.HoldID == nil) != in.Uncredited {
				return ErrConflict
			}
			if prior.Status != "succeeded" {
				return ErrPayment
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if o.Status != "paid" && o.Status != "received" || in.Uncredited != (o.Status == "received") {
			return ErrConflict
		}
		if err = holdRefund(tx, o, actor, in, reason); err != nil {
			return err
		}
		send = true
		return tx.Model(&o).Update("status", "refunding").Error
	})
	if err != nil || !send {
		return err
	}
	return s.syncRefund(ctx, o)
}

func (s *Service) finishRefund(ctx context.Context, id, request string, success bool, at time.Time) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		o, err := findOrder(tx, id, true)
		if err != nil {
			return err
		}
		var row CommerceRefund
		if err = tx.First(&row, "id=? AND order_id=?", request, id).Error; err != nil {
			return err
		}
		if row.Status != "pending" {
			return nil
		}
		if o.Status != "refunding" {
			return ErrConflict
		}
		status, order, kind, delta := "failed", "paid", "recharge_release", o.CreditsMinor
		if success {
			if at.IsZero() {
				return ErrPayment
			}
			status, order, kind, delta = "succeeded", "refunded", "recharge_refund", 0
			o.RefundedAt = &at
		}
		if row.HoldID != nil {
			op, err := postCommerce(tx, row.ActorID, o.ScopeID, "refund-end:"+request, kind,
				row.Reason, delta, -o.CreditsMinor)
			if err != nil {
				return err
			}
			row.OperationID = &op.ID
		} else if !success {
			order = "received"
		}
		if err = paymentEvent(tx, id, "", "refund_"+status, request); err != nil {
			return err
		}
		updates := map[string]any{"operation_id": row.OperationID, "status": status}
		if err = tx.Model(&row).Updates(updates).Error; err != nil {
			return err
		}
		return tx.Model(&o).Updates(map[string]any{"status": order, "refunded_at": o.RefundedAt}).Error
	})
}

func createProductOrder(tx *gorm.DB, o *CommerceOrder, cfg CommerceSettings, actor, wallet string,
	in OrderInput) error {
	for _, p := range cfg.Policy.Products {
		if p.ID != in.ProductID || !p.Enabled {
			continue
		}
		now, err := dbNow(tx)
		if err != nil {
			return err
		}
		ok, err := p.available(tx, actor, now)
		if err != nil {
			return err
		}
		if !ok {
			return ErrConflict
		}
		*o = CommerceOrder{ExpiresAt: p.deadline(now), CreatedAt: now, ID: newID(), Channel: in.Channel,
			ActorID: actor, ScopeID: wallet, RequestID: in.RequestID, ProductID: p.ID, Version: cfg.Version,
			Name: p.Name, AmountFen: p.AmountFen, CreditsMinor: p.CreditsMinor, Status: "pending"}
		return tx.Create(o).Error
	}
	return ErrInvalid
}

func holdRefund(tx *gorm.DB, o CommerceOrder, actor string, in RefundInput, reason string) error {
	row := CommerceRefund{ID: in.RequestID, OrderID: o.ID, ActorID: actor, Reason: reason, Status: "pending"}
	if o.Status == "paid" {
		op, err := postCommerce(tx, actor, o.ScopeID, "refund-hold:"+in.RequestID, "recharge_hold",
			reason, -o.CreditsMinor, o.CreditsMinor)
		if err != nil {
			return err
		}
		row.HoldID = &op.ID
	}
	if err := paymentEvent(tx, o.ID, actor, "refund_requested", row.ID+" "+reason); err != nil {
		return err
	}
	if err := tx.Create(&row).Error; err != nil {
		return err
	}
	return nil
}

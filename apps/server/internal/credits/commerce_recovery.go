package credits

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	errTradeMissing   = errors.Join(ErrPayment, errors.New("merchant record missing"))
	errRefundRejected = errors.Join(ErrPayment, errors.New("refund rejected"))
)

type CommerceEvent struct {
	ID        string    `json:"id"`
	OrderID   string    `json:"orderId"`
	ActorID   *string   `json:"actorId,omitempty"`
	Kind      string    `json:"kind"`
	Note      string    `json:"note"`
	CreatedAt time.Time `json:"createdAt"`
}

func paymentEvent(tx *gorm.DB, id, actor, kind, note string) error {
	row := CommerceEvent{ID: newID(), OrderID: id, Kind: kind, Note: note}
	if actor != "" {
		row.ActorID = &actor
	}
	return tx.Create(&row).Error
}
func (s *Service) PaymentHistory(ctx context.Context, actor, id string) ([]CommerceEvent, error) {
	if _, err := s.ownOrder(ctx, actor, "", id, true); err != nil {
		return nil, err
	}
	rows := []CommerceEvent{}
	err := s.DB.WithContext(ctx).Where("order_id=?", id).Order("created_at DESC,id").Find(&rows).Error
	return rows, err
}

func (c cashier) query(ctx context.Context, o CommerceOrder) (receipt, error) {
	if o.Channel == wechat {
		return c.wxQuery(ctx, o)
	}
	return c.aliQuery(ctx, o)
}
func (c cashier) closeTrade(ctx context.Context, o CommerceOrder) error {
	id := compact(o.ID)
	if o.Channel == wechat {
		return c.wx(ctx, "/v3/pay/transactions/out-trade-no/"+id+"/close",
			map[string]string{"mchid": c.Merchant.Merchant}, nil)
	}
	var r struct {
		Order string `json:"out_trade_no"`
	}
	if err := c.ali(ctx, "alipay.trade.close", "", map[string]string{"out_trade_no": id}, &r); err != nil {
		return err
	}
	if r.Order != id {
		return ErrPayment
	}
	return nil
}
func (s *Service) CloseCheckout(ctx context.Context, actor, wallet, id string, asAdmin bool) error {
	o, err := s.ownOrder(ctx, actor, wallet, id, asAdmin)
	if err != nil {
		return err
	}
	if o.Status == "closed" {
		return nil
	}
	if o.Status != "pending" {
		return ErrConflict
	}
	return s.syncCheckout(ctx, o, true)
}

func (s *Service) syncCheckout(ctx context.Context, o CommerceOrder, closeNow bool) error {
	tx := s.DB.WithContext(ctx)
	closeNow = closeNow || !o.ExpiresAt.After(time.Now())
	if o.StartedAt == nil && closeNow {
		// A competing checkout may just have acquired the right to submit.
		return tx.Transaction(func(t *gorm.DB) error {
			current, err := findOrder(t, o.ID, true)
			if err != nil {
				return err
			}
			if current.StartedAt != nil || current.Status != "pending" {
				return ErrConflict
			}
			if err = paymentEvent(t, o.ID, "", "closed", "未提交"); err != nil {
				return err
			}
			return t.Model(&current).Update("status", "closed").Error
		})
	}
	c, err := s.cashier(tx, o.Version, o.Channel)
	if err != nil {
		return err
	}
	r, err := c.query(ctx, o)
	// An in-flight checkout may not yet be visible. Only accept signed absence
	// after the merchant deadline and a propagation window.
	if err == errTradeMissing && time.Since(o.ExpiresAt) > 5*time.Minute {
		r, err = receipt{Order: o.ID, Status: "closed"}, nil
	}
	if err != nil {
		return err
	}
	if r.Status == "pending" {
		if !closeNow {
			return nil
		}
		if err = c.closeTrade(ctx, o); err != nil {
			return err
		}
		r = receipt{Order: o.ID, Status: "closed"}
	}
	return s.recordPayment(ctx, o.ID, r)
}

type RefundRecovery struct {
	RequestID string `json:"requestId"`
	RefundID  string `json:"refundId"`
	Evidence  string `json:"evidence"`
}

// Retry only the identical refund after a signed negative query and explicit
// operator verification. Missing records alone never release a wallet hold.
func (s *Service) RecoverRefund(ctx context.Context, actor, id string, in RefundRecovery) error {
	note := strings.TrimSpace(in.Evidence)
	if !validID(id) || !validID(in.RefundID) || !validID(in.RequestID) || note == "" ||
		utf8.RuneCountInString(note) > 200 || strings.ContainsAny(note, "\x00\r\n") {
		return ErrInvalid
	}
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return err
	}
	o, err := findOrder(tx, id, false)
	if err != nil {
		return err
	}
	var f CommerceRefund
	if err = tx.Where("order_id=? AND id=?", id, in.RefundID).Take(&f).Error; err != nil {
		return ErrConflict
	}
	c, err := s.cashier(tx, o.Version, o.Channel)
	if err != nil {
		return err
	}
	if f.Status != "pending" || f.SentAt == nil || time.Since(*f.SentAt) < time.Minute {
		return ErrConflict
	}
	ok, at, err := c.refund(ctx, o, f, false)
	if err == nil {
		return s.finishRefund(ctx, id, f.ID, ok, at)
	}
	if err != errTradeMissing {
		return err
	}
	err = tx.Transaction(func(t *gorm.DB) error {
		if e := admin(t, actor); e != nil {
			return e
		}
		res := t.Model(&f).Where("status='pending' AND sent_at=?", *f.SentAt).Update("sent_at", gorm.Expr("now()"))
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrConflict
		}
		event := CommerceEvent{ID: in.RequestID, OrderID: id, ActorID: &actor, Kind: "refund_retry",
			Note: f.ID + " " + note}
		res = t.Clauses(clause.OnConflict{DoNothing: true}).Create(&event)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrConflict
		}
		return nil
	})
	if err != nil {
		return err
	}
	return s.applyRefund(ctx, o, f, c, true)
}

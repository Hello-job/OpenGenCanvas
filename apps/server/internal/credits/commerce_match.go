package credits

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
)

type lineIndex map[[2]string][]billLine

func indexLines(rows []billLine) lineIndex {
	idx := lineIndex{}
	for _, l := range rows {
		k := [2]string{l.Order, l.Kind}
		idx[k] = append(idx[k], l)
	}
	return idx
}
func differenceReason(l billLine, other lineIndex) string {
	rows := other[[2]string{l.Order, l.Kind}]
	switch {
	case len(rows) == 0:
		return "missing"
	case len(rows) > 1:
		return "duplicate"
	case rows[0].Trade != l.Trade:
		return "trade"
	case rows[0].Fen != l.Fen:
		return "amount"
	default:
		return "duplicate"
	}
}

// Statements can contain unrelated merchant activity. A statement alone
// cannot change money. Re-query the frozen merchant and match the exact line.
func (s *Service) verifyDifference(ctx context.Context, start time.Time, a billAccount, l billLine) (string, error) {
	raw := l.Order
	if len(raw) != 32 {
		return "", nil
	}
	id := raw[:8] + "-" + raw[8:12] + "-" + raw[12:16] + "-" + raw[16:20] + "-" + raw[20:]
	if !validID(id) {
		return "", nil
	}
	tx := s.DB.WithContext(ctx)
	var o CommerceOrder
	err := tx.Where("id=? AND channel=? AND version IN ?", id, a.Channel, a.Versions).Take(&o).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if o.AmountFen != l.Fen || l.Trade == "" {
		return "", nil
	}
	c, err := s.cashier(tx, o.Version, o.Channel)
	if err != nil {
		return "", err
	}
	sameDay := func(t time.Time) bool { return !t.Before(start) && t.Before(start.AddDate(0, 0, 1)) }
	if l.Kind == "paid" && o.Trade == nil {
		r, e := c.query(ctx, o)
		if e != nil || r.Status != "paid" || r.Order != id || r.Fen != l.Fen || r.Trade != l.Trade || !sameDay(r.At) {
			return "支付查单未匹配", nil
		}
		if e = s.recordPayment(ctx, id, r); e != nil {
			return "支付入账待复查", nil
		}
		return "已核实支付并入账", nil
	}
	if l.Kind == "refunded" && o.Status == "refunding" && o.Trade != nil && *o.Trade == l.Trade {
		var f CommerceRefund
		if err = tx.Where("order_id=? AND status='pending'", id).Take(&f).Error; err != nil {
			return "", err
		}
		ok, at, e := c.refund(ctx, o, f, false)
		if e != nil || !ok || !sameDay(at) {
			return "退款查单未匹配", nil
		}
		if err = s.finishRefund(ctx, id, f.ID, true, at); err != nil {
			return "", err
		}
		return "已核实退款", nil
	}
	return "", nil
}

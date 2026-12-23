package credits

import (
	"context"
	"encoding/csv"
	"strconv"
	"strings"
	"time"
	"unicode"

	"gorm.io/gorm"
)

func csvCell(v string) string {
	t := strings.TrimLeftFunc(v, unicode.IsSpace)
	if len(t) > 0 && strings.ContainsRune("=+-@", rune(t[0])) {
		return "'" + v
	}
	return v
}
func csvTime(t *time.Time) string {
	if t == nil {
		return ""
	}
	return t.In(chinaDay).Format(time.RFC3339)
}
func (s *Service) ExportCommerce(ctx context.Context, actor, kind, filter string) (string, error) {
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return "", err
	}
	var b strings.Builder
	w := csv.NewWriter(&b)
	write := func(fields ...string) error {
		if b.Len() > 32<<20 {
			return ErrInvalid
		}
		for i, v := range fields {
			fields[i] = csvCell(v)
		}
		return w.Write(fields)
	}
	var err error
	switch kind {
	case "orders":
		err = exportOrders(tx, filter, write)
	case "reports", "differences":
		err = exportReports(tx, kind, write)
	case "refunds":
		err = exportRefunds(tx, write)
	default:
		return "", ErrInvalid
	}
	if err != nil {
		return "", err
	}
	w.Flush()
	return b.String(), w.Error()
}

type writeRow func(...string) error

func exportOrders(tx *gorm.DB, filter string, write writeRow) error {
	if err := write("订单号", "交易号", "用户", "钱包", "渠道", "商品", "金额分", "微积分", "状态", "创建", "支付", "退款"); err != nil {
		return err
	}
	q := tx.Model(&CommerceOrder{})
	if filter != "" {
		q = q.Where("status=? OR id::text=? OR trade=?", filter, filter, filter)
	}
	rows, err := q.Order("created_at DESC,id").Rows()
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var o CommerceOrder
		if err = tx.ScanRows(rows, &o); err != nil {
			return err
		}
		trade := ""
		if o.Trade != nil {
			trade = *o.Trade
		}
		if err = write(o.ID, trade, o.ActorID, o.ScopeID, o.Channel, o.Name, strconv.FormatInt(o.AmountFen, 10),
			strconv.FormatInt(o.CreditsMinor, 10), o.Status, csvTime(&o.CreatedAt),
			csvTime(o.PaidAt), csvTime(o.RefundedAt)); err != nil {
			return err
		}
	}
	return rows.Err()
}

func exportRefunds(tx *gorm.DB, write writeRow) error {
	if err := write("退款号", "订单号", "渠道", "金额分", "发起人", "原因", "状态", "创建", "请求", "退款"); err != nil {
		return err
	}
	rows, err := tx.Table("commerce_refunds f").Select("f.*,o.channel,o.amount_fen,o.refunded_at").
		Joins("JOIN commerce_orders o ON o.id=f.order_id").Order("f.created_at DESC,f.id").Rows()
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var f struct {
			CommerceRefund
			Channel    string
			AmountFen  int64
			RefundedAt *time.Time
		}
		if err = tx.ScanRows(rows, &f); err != nil {
			return err
		}
		if f.Status != "succeeded" {
			f.RefundedAt = nil
		}
		if err = write(f.ID, f.OrderID, f.Channel, strconv.FormatInt(f.AmountFen, 10), f.ActorID, f.Reason, f.Status,
			csvTime(&f.CreatedAt), csvTime(f.SentAt), csvTime(f.RefundedAt)); err != nil {
			return err
		}
	}
	return rows.Err()
}
func exportReports(tx *gorm.DB, kind string, write writeRow) error {
	header := []string{"核对编号", "账单日", "渠道", "商户", "核对时间"}
	if kind == "reports" {
		header = append(header, "状态", "支付分", "退款分", "核对记录")
	} else {
		header = append(header, "来源", "原因", "类型", "订单号", "交易号", "金额分", "跟进")
	}
	if err := write(header...); err != nil {
		return err
	}
	var rows []CommerceReport
	return tx.Order("id").FindInBatches(&rows, 50, func(_ *gorm.DB, _ int) error {
		if err := attachReportNotes(tx, rows); err != nil {
			return err
		}
		for _, r := range rows {
			if err := writeReport(r, kind, write); err != nil {
				return err
			}
		}
		return nil
	}).Error
}
func writeReport(r CommerceReport, kind string, write writeRow) error {
	base := []string{r.ID, r.Day, r.Channel, r.Merchant, csvTime(&r.CreatedAt)}
	if kind == "reports" {
		paid, refund := strconv.FormatInt(r.PaidFen, 10), strconv.FormatInt(r.RefundedFen, 10)
		if r.Status == "unavailable" {
			paid, refund = "", ""
		}
		return write(append(base, r.Status, paid, refund, strings.Join(r.Repairs, " / "))...)
	}
	for i, d := range r.Differences {
		var notes []string
		for _, n := range r.Notes {
			if n.Item == i {
				notes = append(notes, csvTime(&n.CreatedAt)+" "+n.ActorID+" "+n.Evidence)
			}
		}
		err := write(append(base, d.Side, d.Reason, d.Line.Kind, d.Line.Order, d.Line.Trade,
			strconv.FormatInt(d.Line.Fen, 10), strings.Join(notes, " / "))...)
		if err != nil {
			return err
		}
	}
	return nil
}

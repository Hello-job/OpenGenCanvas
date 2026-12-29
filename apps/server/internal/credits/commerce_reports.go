package credits

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Difference struct {
	Reason string   `json:"reason,omitempty"`
	Side   string   `json:"side"`
	Line   billLine `json:"line"`
}

type CommerceReport struct {
	Notes       []CommerceReview `json:"notes,omitempty" gorm:"-"`
	Repairs     []string         `json:"repairs" gorm:"serializer:json"`
	ID          string           `json:"id"`
	Day         string           `json:"day"`
	Channel     string           `json:"channel"`
	Merchant    string           `json:"merchant"`
	Status      string           `json:"status"`
	PaidFen     int64            `json:"paidFen"`
	RefundedFen int64            `json:"refundedFen"`
	Differences []Difference     `json:"differences" gorm:"serializer:json"`
	CreatedAt   time.Time        `json:"createdAt"`
}

type billAccount struct {
	Channel, Merchant string
	Versions          []int64
}

func billAccounts(tx *gorm.DB) ([]billAccount, error) {
	var settings []CommerceSettings
	if err := tx.Select("version", "policy").Order("version").Find(&settings).Error; err != nil {
		return nil, err
	}
	accounts := map[string]*billAccount{}
	for _, cfg := range settings {
		for _, channel := range []string{wechat, alipay} {
			m := cfg.Policy.Gateway.merchant(channel)
			if m.Merchant == "" {
				continue
			}
			id := m.Merchant
			if m.Sandbox {
				id += "-sandbox"
			}
			key := channel + ":" + id
			if accounts[key] == nil {
				accounts[key] = &billAccount{Channel: channel, Merchant: id}
			}
			a := accounts[key]
			a.Versions = append(a.Versions, cfg.Version)
		}
	}
	result := make([]billAccount, 0, len(accounts))
	for _, a := range accounts {
		result = append(result, *a)
	}
	return result, nil
}

func compareBill(report *CommerceReport, local, remote []billLine) {
	unmatched := map[billLine]int{}
	left, right := indexLines(local), indexLines(remote)
	for _, l := range local {
		unmatched[l]++
	}
	for _, l := range remote {
		if l.Kind == "paid" {
			report.PaidFen += l.Fen
		} else {
			report.RefundedFen += l.Fen
		}
		if unmatched[l] > 0 {
			unmatched[l]--
			continue
		}
		report.Differences = append(report.Differences, Difference{Side: "provider",
			Line: l, Reason: differenceReason(l, left)})
	}
	for l, n := range unmatched {
		for range n {
			report.Differences = append(report.Differences, Difference{Side: "local",
				Line: l, Reason: differenceReason(l, right)})
		}
	}
	report.Status = "matched"
	if len(report.Differences) > 0 {
		report.Status = "different"
	}
}

func localBill(tx *gorm.DB, a billAccount, start time.Time) ([]billLine, error) {
	end := start.AddDate(0, 0, 1)
	var orders []CommerceOrder
	err := tx.Where("channel=? AND version IN ?", a.Channel, a.Versions).
		Where("(paid_at>=? AND paid_at<?) OR (refunded_at>=? AND refunded_at<?)", start, end, start,
			end).Find(&orders).Error
	if err != nil {
		return nil, err
	}
	var rows []billLine
	for _, o := range orders {
		for kind, at := range map[string]*time.Time{"paid": o.PaidAt, "refunded": o.RefundedAt} {
			if at != nil && !at.Before(start) && at.Before(end) {
				rows = append(rows, billLine{compact(o.ID), *o.Trade, kind, o.AmountFen})
			}
		}
	}
	return rows, nil
}

func (s *Service) runBill(ctx context.Context, start time.Time, a billAccount, auto bool) error {
	tx := s.DB.WithContext(ctx)
	report := CommerceReport{ID: newID(), Day: start.Format(time.DateOnly), Channel: a.Channel, Merchant: a.Merchant,
		Status: "unavailable", Repairs: []string{}, Differences: []Difference{}}
	if auto {
		var last CommerceReport
		err := tx.Where("day=? AND channel=? AND merchant=?", report.Day, a.Channel, a.Merchant).
			Order("created_at DESC").Take(&last).Error
		if err == nil && (last.Status == "matched" || time.Since(last.CreatedAt) < 3*time.Hour) {
			return nil
		}
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
	}
	c, err := s.cashier(tx, a.Versions[len(a.Versions)-1], a.Channel)
	if err != nil {
		return err
	}
	remote, err := c.bill(ctx, report.Day)
	if err == nil {
		if err = s.repairBill(ctx, start, a, &report, remote); err != nil {
			return err
		}
	}
	return tx.Create(&report).Error
}

func (s *Service) ReconcileDay(ctx context.Context, actor, day string) error {
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return err
	}
	start, err := time.ParseInLocation(time.DateOnly, day, chinaDay)
	if err != nil || !start.AddDate(0, 0, 1).Before(time.Now()) {
		return ErrInvalid
	}
	accounts, err := billAccounts(tx)
	if err != nil {
		return err
	}
	if len(accounts) == 0 {
		return ErrInvalid
	}
	for _, a := range accounts {
		if err = s.runBill(ctx, start, a, false); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) Reports(ctx context.Context, actor string, offset int) ([]CommerceReport, error) {
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return nil, err
	}
	rows := []CommerceReport{}
	err := tx.Order("created_at DESC,id").Offset(offset).Limit(20).Find(&rows).Error
	if err == nil {
		err = attachReportNotes(tx, rows)
	}
	return rows, err
}

func (s *Service) pollOrders(ctx context.Context) error {
	var failures error
	for range 40 {
		var o CommerceOrder
		err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			err := tx.Clauses(clause.Locking{Strength: "UPDATE", Options: "SKIP LOCKED"}).
				Where("status IN ('refunding','received') OR " +
					"(status='pending' AND (started_at IS NOT NULL OR expires_at<=now()))").
				Where("checked_at IS NULL OR checked_at<now()-interval '3 minutes'").
				Order("checked_at NULLS FIRST,created_at").Take(&o).Error
			if err != nil {
				return err
			}
			return tx.Model(&o).Update("checked_at", gorm.Expr("now()")).Error
		})
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return failures
		}
		if err != nil {
			return errors.Join(failures, err)
		}
		err = s.syncOrder(ctx, o)
		if err != nil && !errors.Is(err, ErrPayment) {
			failures = errors.Join(failures, err)
		}
		if e := s.DB.WithContext(ctx).Model(&o).Update("check_failed", err != nil).Error; e != nil {
			return errors.Join(failures, e)
		}
	}
	return failures
}

func (s *Service) scheduledBills(ctx context.Context) error {
	now := time.Now().In(chinaDay)
	if now.Hour() < 11 {
		now = now.AddDate(0, 0, -1)
	}
	start, err := time.ParseInLocation(time.DateOnly, now.Format(time.DateOnly), chinaDay)
	if err != nil {
		return err
	}
	accounts, err := billAccounts(s.DB.WithContext(ctx))
	if err != nil {
		return err
	}
	var failures error
	for _, a := range accounts {
		var first CommerceOrder
		err := s.DB.WithContext(ctx).
			Where("version IN ? AND channel=? AND started_at IS NOT NULL", a.Versions, a.Channel).
			Order("created_at").Take(&first).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		for n := 1; n <= 7; n++ {
			day := start.AddDate(0, 0, -n)
			if !first.CreatedAt.Before(day.AddDate(0, 0, 1)) {
				break
			}
			if err = s.runBill(ctx, day, a, true); err != nil {
				failures = errors.Join(failures, err)
			}
		}
	}
	return failures
}

func (s *Service) RunPayments(ctx context.Context, failed func(string)) {
	done := make(chan struct{})
	go func() {
		defer close(done)
		paymentLoop(ctx, failed, time.Hour, s.scheduledBills, "payment_reconciliation")
	}()
	paymentLoop(ctx, failed, time.Minute, s.pollOrders, "payment_poll")
	<-done
}
func paymentLoop(ctx context.Context, failed func(string), interval time.Duration,
	fn func(context.Context) error, msg string) {
	timer := time.NewTicker(interval)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			if fn(ctx) != nil && ctx.Err() == nil {
				failed(msg)
			}
		}
	}
}

func (s *Service) repairBill(ctx context.Context, start time.Time, a billAccount,
	report *CommerceReport, remote []billLine) error {
	tx := s.DB.WithContext(ctx)
	local, err := localBill(tx, a, start)
	if err != nil {
		return err
	}
	compareBill(report, local, remote)
	idx := indexLines(remote)
	for _, d := range report.Differences {
		if d.Side != "provider" || d.Reason != "missing" || len(idx[[2]string{d.Line.Order, d.Line.Kind}]) != 1 {
			continue
		}
		action, err := s.verifyDifference(ctx, start, a, d.Line)
		if err != nil {
			return err
		}
		if action != "" {
			report.Repairs = append(report.Repairs, d.Line.Order+" "+action)
		}
	}
	if len(report.Repairs) > 0 {
		local, err = localBill(tx, a, start)
		if err != nil {
			return err
		}
		report.PaidFen, report.RefundedFen, report.Differences = 0, 0, []Difference{}
		compareBill(report, local, remote)
	}
	return nil
}

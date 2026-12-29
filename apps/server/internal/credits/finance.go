package credits

import (
	"context"
	"encoding/json"
	"gorm.io/gorm"
	"math/big"
	"sort"
	"strings"
	"time"

	"opengencanvas.local/server/internal/platform"
)

type CoveredAmounts struct {
	Orders int    `json:"orders"`
	Cost   string `json:"cost"`
	Profit string `json:"profit"`
}
type FinanceTotals struct {
	ActivityTotals
	Failed        int    `json:"failed"`
	Completed     int    `json:"completed"`
	P95MS         *int64 `json:"p95Ms,omitempty"`
	LossOrders    int    `json:"lossOrders"`
	LossCNY       string `json:"lossCny"`
	Compared      int    `json:"compared"`
	DifferenceCNY string `json:"differenceCny"`

	PartialEstimate   *CoveredAmounts `json:"partialEstimate,omitempty"`
	PartialReceipt    *CoveredAmounts `json:"partialReceipt,omitempty"`
	UnsettledReceipts int             `json:"unsettledReceipts"`
	Settled           int             `json:"settled"`
	Released          int             `json:"released"`
	Pending           int             `json:"pending"`
	Shadow            int             `json:"shadow"`
	Revenue           string          `json:"revenue"`
	PendingAmount     string          `json:"pendingAmount"`
	Estimated         int             `json:"estimated"`
	Receipted         int             `json:"receipted"`
	QuotaReceipts     int             `json:"quotaReceipts"`
	Unknown           int             `json:"unknown"`
	EstimatedCNY      string          `json:"estimatedCny,omitempty"`
	ReceiptCNY        string          `json:"receiptCny,omitempty"`
	EstimatedProfit   string          `json:"estimatedProfit,omitempty"`
	ReceiptProfit     string          `json:"receiptProfit,omitempty"`
}
type FinanceRow struct {
	FinanceTotals
	ModelID        string `json:"modelId"`
	ModelName      string `json:"modelName"`
	ChannelModelID string `json:"channelModelId"`
	ChannelName    string `json:"channelName"`
	UpstreamModel  string `json:"upstreamModel"`
}
type FinanceDay struct {
	FinanceTotals
	Date string `json:"date"`
}
type FinanceReport struct {
	Period PeriodActivity `json:"period"`
	ActivityReport
	Trend []FinanceDay  `json:"trend"`
	Total FinanceTotals `json:"total"`
	Items []FinanceRow  `json:"items"`
}

func receiptAmount(v ExecutionView) *SupplierAmount {
	bill := v.SupplierBill
	if bill == nil || (bill.Currency != "CNY" && bill.Currency != "USD") {
		return nil
	}
	return &SupplierAmount{Currency: bill.Currency, Amount: bill.Amount}
}

func orderMargins(v *ExecutionView, c ExecutionCharge, policy *GlobalPolicy) {
	if policy == nil || c.State != "settled" || c.Consumed == nil || !enforced(c.Mode) || c.IsBudget {
		return
	}
	v.EstimatedMargin = previewMargin(policy.Policy, *c.Consumed, v.SupplierEstimate)
	v.ReceiptMargin = previewMargin(policy.Policy, *c.Consumed, receiptAmount(*v))
}

type moneyTotal struct {
	cost, profit big.Rat
	covered      int
}

func (m *moneyTotal) add(margin *PriceMargin) {
	if margin == nil {
		return
	}
	m.cost.Add(&m.cost, margin.cost)
	m.profit.Add(&m.profit, margin.profit)
	m.covered++
}

func (m *moneyTotal) result(orders int) (string, string, *CoveredAmounts) {
	if m.covered == 0 {
		return "", "", nil
	}
	cost, profit := moneyText(&m.cost), moneyText(&m.profit)
	if m.covered != orders {
		return "", "", &CoveredAmounts{Orders: m.covered, Cost: cost, Profit: profit}
	}
	return cost, profit, nil
}

type financeSum struct {
	embedding big.Rat
	FinanceRow
	loss, difference            big.Rat
	durations                   []int64
	revenue, pending            big.Int
	estimate, receipt, verified moneyTotal
	prior, verifiedLoss         big.Rat
}

func (s *financeSum) add(c ExecutionCharge, v ExecutionView) {
	if c.Mode == platform.CreditBillingShadow {
		s.Shadow++
		return
	}
	if c.State != "settled" && v.SupplierBill != nil {
		s.UnsettledReceipts++
	}
	if c.UpstreamState == "succeeded" || c.UpstreamState == "failed" {
		s.Completed++
		if c.UpstreamState == "failed" {
			s.Failed++
		}
	}
	if c.State == "settled" || c.State == "released" {
		if !c.UpdatedAt.Before(c.CreatedAt) && !c.CreatedAt.IsZero() {
			s.durations = append(s.durations, c.UpdatedAt.Sub(c.CreatedAt).Milliseconds())
		}
	}
	if v.EstimatedMargin != nil && v.ReceiptMargin != nil {
		s.Compared++
		s.difference.Add(&s.difference, new(big.Rat).Sub(v.ReceiptMargin.cost, v.EstimatedMargin.cost))
	}
	switch c.State {
	case "reserved", "uncertain":
		s.Pending++
		if c.Amount != nil {
			s.pending.Add(&s.pending, big.NewInt(*c.Amount))
		}
		return
	case "released":
		s.Released++
		s.addLoss(c, v)
		return
	case "settled":
		s.Settled++
		if c.Consumed != nil {
			s.revenue.Add(&s.revenue, big.NewInt(*c.Consumed))
		}
	default:
		return
	}
	if v.SupplierEstimate != nil {
		s.Estimated++
	}
	if receiptAmount(v) != nil {
		s.Receipted++
	} else if v.SupplierEstimate == nil {
		s.Unknown++
	}
	if v.SupplierBill != nil && v.SupplierBill.Currency == "QUOTA" {
		s.QuotaReceipts++
	}
	s.estimate.add(v.EstimatedMargin)
	s.receipt.add(v.ReceiptMargin)
}

func (s *financeSum) result() FinanceRow {
	s.EmbeddingCNY = moneyText(&s.embedding)
	s.VerifiedLossCNY = moneyText(&s.verifiedLoss)
	s.PriorCostCNY = moneyText(&s.prior)
	s.VerifiedCNY, s.VerifiedProfit, s.PartialVerified = s.verified.result(s.Settled)
	s.LossCNY = moneyText(&s.loss)
	s.DifferenceCNY = moneyText(&s.difference)
	if n := len(s.durations); n > 0 {
		sort.Slice(s.durations, func(i, j int) bool { return s.durations[i] < s.durations[j] })
		s.P95MS = &s.durations[(95*n-1)/100]
	}
	s.Revenue = s.revenue.String()
	s.PendingAmount = s.pending.String()
	s.EstimatedCNY, s.EstimatedProfit, s.PartialEstimate = s.estimate.result(s.Settled)
	s.ReceiptCNY, s.ReceiptProfit, s.PartialReceipt = s.receipt.result(s.Settled)
	return s.FinanceRow
}

// One row per business charge. Ignore parent envelopes and wait for inference
// budget settlement before counting its leaves. No joins to attempts or live tariffs.
func (s *Service) Finance(ctx context.Context, actor string, days int) (FinanceReport, error) {
	return s.Report(ctx, actor, FinanceFilter{Days: days})
}

type FinanceFilter struct {
	Days                                                        int
	From, To, Basis, Actor, Model, Channel, Kind, Action, Group string
}

const reportSalesChannel = "coalesce(c.channel_model_id::text," +
	"c.price_snapshot #>> '{direct,ChannelModelID}',c.model_id)"

var reportingZone = time.FixedZone("Asia/Shanghai", 8*3600)

func (f FinanceFilter) query(tx *gorm.DB) (*gorm.DB, error) {
	if f.Days < 1 || f.Days > 90 || len(f.Channel) > 200 ||
		(f.Basis != "" && f.Basis != "created" && f.Basis != "settled") {
		return nil, ErrInvalid
	}
	// Prepaid children are recognized at root settlement. Direct debits use their own receipt.
	terminal := "(SELECT min(e.created_at) FROM credit_execution_events e " +
		"WHERE e.charge_id=c.id AND e.state IN ('settled','released'))"
	parent := "(SELECT min(e.created_at) FROM credit_execution_events e WHERE e.charge_id=p.id AND e.state='settled')"
	stamp := "c.created_at"
	q := tx.Table("credit_execution_charges c").
		Joins("LEFT JOIN credit_execution_charges p ON c.kind='agent_model' AND p.business_id=c.parent_business_id").
		Where("NOT c.is_budget AND c.mode IN ?", []string{platform.CreditBillingEnforced, platform.CreditBillingShadow})
	if f.Basis == "settled" {
		q = q.Where("c.state IN ('settled','released') " +
			"AND (c.kind<>'agent_model' OR c.state='released' OR p.state='settled' " +
			"OR c.price_snapshot->>'payPerUse'='true')")
		stamp = "CASE WHEN c.kind='agent_model' AND c.state='settled' " +
			"AND c.price_snapshot->>'payPerUse' IS DISTINCT FROM 'true' " +
			"THEN greatest(coalesce(" + terminal + ",c.updated_at),coalesce(" +
			parent + ",p.updated_at)) " +
			"ELSE coalesce(" + terminal + ",c.updated_at) END"
	}
	if f.From == "" && f.To == "" {
		q = q.Where("("+stamp+")>=now()-make_interval(days => ?)", f.Days)
	} else {
		a, e := time.ParseInLocation(time.DateOnly, f.From, reportingZone)
		b, e2 := time.ParseInLocation(time.DateOnly, f.To, reportingZone)
		if e != nil || e2 != nil || b.Before(a) || b.Sub(a) >= 90*24*time.Hour {
			return nil, ErrInvalid
		}
		q = q.Where("("+stamp+")>=? AND ("+stamp+")<?", a, b.AddDate(0, 0, 1))
	}
	for col, v := range map[string]string{"c.actor_id": f.Actor, "c.model_id": f.Model,
		"c.kind": f.Kind, "c.action": f.Action,
		"coalesce(c.price_snapshot #>> '{sales,id}','default')": f.Group} {
		if len(v) > 200 {
			return nil, ErrInvalid
		}
		if v != "" {
			q = q.Where(col+"=?", v)
		}
	}
	if f.Channel != "" {
		q = q.Where("("+reportSalesChannel+"=? OR EXISTS (SELECT 1 FROM model_route_attempts a "+
			"WHERE a.business_id=c.business_id AND a.channel_model_id::text=? AND a.status<>'skipped') OR EXISTS "+
			"(SELECT 1 FROM supplier_cost_evidence e WHERE e.charge_id=c.id AND e.channel_id=?))",
			f.Channel, f.Channel, f.Channel)
	}
	return q.Select("c.*,coalesce(p.state,'') AS budget_state,(" + stamp + ") AS report_time,coalesce(" +
		terminal + ",c.updated_at) AS terminal_time" + reportActivitySQL), nil
}
func (s *Service) Report(ctx context.Context, actor string, f FinanceFilter) (FinanceReport, error) {
	out := FinanceReport{Items: []FinanceRow{}, Trend: []FinanceDay{}}
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return out, err
	}
	q, err := f.query(tx)
	if err != nil {
		return out, err
	}
	rows, err := q.Order("report_time DESC,c.id DESC").Rows()
	if err != nil {
		return out, err
	}
	defer rows.Close()
	paid := purchases{}
	total := &financeSum{}
	groups := map[[3]string]*financeSum{}
	days := map[string]*financeSum{}
	users, failures := map[string]*financeSum{}, map[string]*financeSum{}
	for rows.Next() {
		var row reportCharge
		if err := tx.ScanRows(rows, &row); err != nil {
			return out, err
		}
		v := executionView(row.ExecutionCharge, true)
		if err := paid.addChannel(row, v, f.Channel); err != nil {
			return out, err
		}
		if err := out.PurchaseCoverage.add(row, v, f.Channel); err != nil {
			return out, err
		}
		channel := v.ChannelModelID
		if channel == "" {
			channel = row.ModelID
		}
		if f.Channel == "" || f.Channel == channel {
			if err := accumulate(row, v, total, groups, days, users, failures); err != nil {
				return out, err
			}
		}
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	if err := periodActivity(tx, f, &out.Period); err != nil {
		return out, err
	}
	out.Purchases = paid.list()
	out.Users, out.Failures = activityRows(users), activityRows(failures)
	if err := queueNow(tx, &out.ActivityReport); err != nil {
		return out, err
	}
	out.Total = total.result().FinanceTotals
	for date, x := range days {
		out.Trend = append(out.Trend, FinanceDay{FinanceTotals: x.result().FinanceTotals, Date: date})
	}
	sort.Slice(out.Trend, func(i, j int) bool { return out.Trend[i].Date < out.Trend[j].Date })
	for _, x := range groups {
		out.Items = append(out.Items, x.result())
	}
	sort.Slice(out.Items, func(i, j int) bool {
		a, b := out.Items[i], out.Items[j]
		return strings.Compare(a.ModelName+a.ModelID+a.ChannelModelID+a.UpstreamModel,
			b.ModelName+b.ModelID+b.ChannelModelID+b.UpstreamModel) < 0
	})
	return out, nil
}

func (s *financeSum) addLoss(c ExecutionCharge, v ExecutionView) {
	var f PriceSnapshot
	if receiptAmount(v) != nil && json.Unmarshal([]byte(c.PriceSnapshotJSON), &f) == nil && f.Valuation != nil {
		if loss := previewMargin(f.Valuation.Policy, 0, receiptAmount(v)); loss != nil && loss.cost.Sign() > 0 {
			s.LossOrders++
			s.loss.Add(&s.loss, loss.cost)
		}
	}
}

func accumulate(row reportCharge, v ExecutionView, total *financeSum, groups map[[3]string]*financeSum,
	days, users, failures map[string]*financeSum) error {
	c := row.ExecutionCharge
	c.UpdatedAt = row.TerminalTime
	if c.Kind == "agent_model" && c.State == "settled" && row.BudgetState != "settled" && !c.payPerUse() {
		c.State = "uncertain"
		// Only a change in recognition requires re-reading the frozen cost snapshot.
		v = executionView(c, true)
	}
	row.ExecutionCharge = c
	key := [3]string{c.ModelID, v.ChannelModelID, v.UpstreamModel}
	if groups[key] == nil {
		groups[key] = &financeSum{FinanceRow: FinanceRow{ModelID: c.ModelID, ModelName: c.ModelName,
			ChannelModelID: v.ChannelModelID, ChannelName: v.ChannelName, UpstreamModel: v.UpstreamModel}}
	}
	date := row.ReportTime.In(reportingZone).Format(time.DateOnly)
	buckets := []*financeSum{total, groups[key], activityBucket(days, date), activityBucket(users, c.ActorID)}
	if c.UpstreamState == "failed" {
		reason := row.FailureReason
		if reason == "" {
			reason = c.Reason
		}
		buckets = append(buckets, activityBucket(failures, reason))
	}
	final, prior, err := effectiveCosts(row, v)
	if err != nil {
		return err
	}
	for _, s := range buckets {
		s.add(c, v)
		s.addActivity(row, v, final, prior)
	}
	return nil
}

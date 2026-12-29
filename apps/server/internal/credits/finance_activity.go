package credits

import (
	"encoding/json"
	"gorm.io/gorm"
	"math/big"
	"opengencanvas.local/server/internal/platform"
	"sort"
	"time"
)

type ActivityTotals struct {
	Embeddings         int             `json:"embeddings"`
	EmbeddingCovered   int             `json:"embeddingCovered"`
	EmbeddingCNY       string          `json:"embeddingCny"`
	VerifiedLossCNY    string          `json:"verifiedLossCny"`
	Requests           int             `json:"requests"`
	SuccessfulRequests int             `json:"successfulRequests"`
	EndedRequests      int             `json:"endedRequests"`
	SuccessfulOrders   int             `json:"successfulOrders"`
	InputTokens        int64           `json:"inputTokens"`
	OutputTokens       int64           `json:"outputTokens"`
	CachedTokens       int64           `json:"cachedTokens"`
	WithUsage          int             `json:"withUsage"`
	VideoMS            int64           `json:"videoMs"`
	Corrections        int             `json:"corrections"`
	VerifiedCNY        string          `json:"verifiedCny,omitempty"`
	VerifiedProfit     string          `json:"verifiedProfit,omitempty"`
	PartialVerified    *CoveredAmounts `json:"partialVerified,omitempty"`
	PriorCostCNY       string          `json:"priorCostCny"`
}
type ActivityGroup struct {
	Key string `json:"key"`
	FinanceTotals
}
type ChannelCost struct {
	ChannelID string `json:"channelId"`
	Currency  string `json:"currency"`
	Amount    string `json:"amount"`
	Attempts  int    `json:"attempts"`
}
type purchases map[[2]string]*ChannelCost

// Split by actual supplier and original currency. Never add quota to currency totals.
func (p purchases) addChannel(r reportCharge, v ExecutionView, channel string) error {
	var lines []CostEvidence
	if err := json.Unmarshal([]byte(r.EvidenceJSON), &lines); err != nil {
		return err
	}
	final := v.SupplierBill
	for _, line := range lines {
		if line.Attempt == r.RouteAttempt+1 {
			final = nil
		}
		if channel == "" || channel == line.ChannelID {
			p.record(line.ChannelID, line.Currency, line.Amount)
		}
	}
	if final != nil && (channel == "" || channel == v.ChannelModelID) {
		amount := final.Amount
		if final.Currency == "QUOTA" && amount == "" {
			amount = final.Credits
		}
		p.record(v.ChannelModelID, final.Currency, amount)
	}
	return nil
}
func (p purchases) record(channel, currency, amount string) {
	n, ok := new(big.Rat).SetString(amount)
	if !ok || n.Sign() < 0 || currency != "USD" && currency != "CNY" && currency != "QUOTA" {
		return
	}
	key := [2]string{channel, currency}
	if p[key] == nil {
		p[key] = &ChannelCost{ChannelID: channel, Currency: currency, Amount: "0"}
	}
	row := p[key]
	prev, _ := new(big.Rat).SetString(row.Amount)
	sum := prev.Add(prev, n)
	// Supplier decimals can have more fractional places than displayed yuan estimates.
	digits, exact := sum.FloatPrec()
	if !exact || digits > 128 {
		return
	}
	row.Amount = sum.FloatString(digits)
	row.Attempts++
}
func (p purchases) list() []ChannelCost {
	out := make([]ChannelCost, 0, len(p))
	for _, x := range p {
		out = append(out, *x)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ChannelID+out[i].Currency < out[j].ChannelID+out[j].Currency })
	return out
}

type ActivityReport struct {
	PurchaseCoverage PurchaseCoverage `json:"purchaseCoverage"`
	Purchases        []ChannelCost    `json:"purchases"`
	Users            []ActivityGroup  `json:"users"`
	Failures         []ActivityGroup  `json:"failures"`
	QueuedMedia      int64            `json:"queuedMedia"`
	QueuedRuns       int64            `json:"queuedRuns"`
	QueuedAt         *int64           `json:"oldestMinutes,omitempty"`
}
type reportCharge struct {
	ExecutionCharge
	BudgetState                                 string
	ReportTime, TerminalTime                    time.Time
	FailureReason                               string
	EvidenceJSON, AttemptCostsJSON              string
	Requests, SuccessfulRequests, EndedRequests int
	VideoMS                                     int64
}

// Keep raw provider receipts separate from verified supplier corrections. Each
// attempt has at most one effective correction. Only the last attempt inherits
// the original immutable receipt when no correction is available.
const reportActivitySQL = `,
(SELECT e.reason FROM credit_execution_events e WHERE e.charge_id=c.id AND e.upstream_state='failed'
 ORDER BY e.id LIMIT 1) AS failure_reason,
COALESCE((SELECT json_agg(x) FROM (
 SELECT DISTINCT ON (attempt) attempt,channel_id AS "channelId",currency,amount FROM supplier_cost_evidence
 WHERE charge_id=c.id AND confirmed ORDER BY attempt,id DESC
) x),'[]')::text AS evidence_json,
COALESCE((SELECT json_agg(json_build_object(
 'attempt',a.attempt,'channelId',a.channel_model_id,'status',a.status,
 'disputed',EXISTS (SELECT 1 FROM supplier_cost_evidence e WHERE e.charge_id=c.id
 AND e.attempt=a.attempt AND NOT e.confirmed AND e.id>coalesce((SELECT max(done.id)
 FROM supplier_cost_evidence done WHERE done.charge_id=c.id AND done.attempt=a.attempt AND done.confirmed),0))))
 FROM model_route_attempts a WHERE a.business_id=c.business_id AND a.status<>'skipped'),
 '[]')::text AS attempt_costs_json,
(SELECT count(*) FROM model_route_attempts a WHERE a.business_id=c.business_id AND status<>'skipped') AS requests,
(SELECT count(*) FROM model_route_attempts a WHERE a.business_id=c.business_id
 AND status='succeeded') AS successful_requests,
(SELECT count(*) FROM model_route_attempts a WHERE a.business_id=c.business_id
 AND status IN ('succeeded','rejected','failed')) AS ended_requests,
COALESCE((SELECT sum(duration_ms) FROM video_assets a WHERE a.task_id=CASE
 WHEN c.business_id ~ '^media:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
 THEN substr(c.business_id,7)::uuid END),0) AS video_ms`

func queueNow(tx *gorm.DB, r *ActivityReport) error {
	var row struct {
		QueuedMedia, QueuedRuns int64
		QueuedAt                *int64
	}
	err := tx.Table("(?) q", tx.Raw(`SELECT 'media' AS kind, created_at FROM image_tasks WHERE status='queued'
 UNION ALL SELECT 'run',created_at FROM agent_runs WHERE status='queued'`)).
		Select(`count(*) FILTER(WHERE kind='media') AS queued_media,count(*) FILTER(WHERE kind='run') AS queued_runs,
 floor(extract(epoch from now()-min(created_at))/60)::bigint AS queued_at`).Scan(&row).Error
	r.QueuedMedia, r.QueuedRuns, r.QueuedAt = row.QueuedMedia, row.QueuedRuns, row.QueuedAt
	return err
}

func activityRows(m map[string]*financeSum) []ActivityGroup {
	rows := make([]ActivityGroup, 0, len(m))
	for key, s := range m {
		rows = append(rows, ActivityGroup{Key: key, FinanceTotals: s.result().FinanceTotals})
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].Key < rows[j].Key })
	return rows
}
func activityBucket(m map[string]*financeSum, key string) *financeSum {
	if m[key] == nil {
		m[key] = &financeSum{}
	}
	return m[key]
}
func (s *financeSum) addActivity(r reportCharge, v ExecutionView, final, prior *big.Rat) {
	s.Requests += r.Requests
	s.SuccessfulRequests += r.SuccessfulRequests
	s.EndedRequests += r.EndedRequests
	s.VideoMS += r.VideoMS
	s.addUsage(v)
	if r.Action == "embedding" {
		s.Embeddings++
		cost := platformEmbeddingCost(r, v, final)
		if cost != nil {
			s.EmbeddingCovered++
			s.embedding.Add(&s.embedding, cost)
		}
	}
	if r.Mode == platform.CreditBillingShadow {
		return
	}
	if r.UpstreamState == "succeeded" {
		s.SuccessfulOrders++
	}
	if r.EvidenceJSON != "[]" {
		s.Corrections++
	}
	if prior != nil {
		s.prior.Add(&s.prior, prior)
	}
	if r.State == "released" {
		if prior != nil {
			s.verifiedLoss.Add(&s.verifiedLoss, prior)
		}
		if final != nil {
			s.verifiedLoss.Add(&s.verifiedLoss, final)
		}
	}
	if final == nil || prior == nil {
		return
	}
	cost := new(big.Rat).Add(final, prior)

	if r.State != "settled" || r.Consumed == nil {
		return
	}
	var f PriceSnapshot
	if json.Unmarshal([]byte(r.PriceSnapshotJSON), &f) != nil || f.Valuation == nil {
		return
	}
	m := previewMargin(f.Valuation.Policy, *r.Consumed, &SupplierAmount{Currency: "CNY", Amount: "0"})
	if m != nil {
		m.cost = cost
		m.profit.Sub(m.profit, cost)
		s.verified.add(m)
	}
}
func effectiveCosts(r reportCharge, v ExecutionView) (*big.Rat, *big.Rat, error) {
	var rows []CostEvidence
	if err := json.Unmarshal([]byte(r.EvidenceJSON), &rows); err != nil {
		return nil, nil, err
	}
	var f PriceSnapshot
	if json.Unmarshal([]byte(r.PriceSnapshotJSON), &f) != nil || f.Valuation == nil {
		return nil, nil, nil
	}
	final := receiptAmount(v)
	prior := new(big.Rat)
	for _, e := range rows {
		b := &SupplierAmount{Currency: e.Currency, Amount: e.Amount}
		if e.Attempt == r.RouteAttempt+1 {
			final = b
			continue
		}
		m := previewMargin(f.Valuation.Policy, 0, b)
		if m == nil {
			return nil, nil, nil
		}
		prior.Add(prior, m.cost)
	}
	m := previewMargin(f.Valuation.Policy, 0, final)
	if incompletePriorAttempt(r, rows) {
		return nil, prior, nil
	}
	if m == nil {
		return nil, prior, nil
	}
	return m.cost, prior, nil
}

func platformEmbeddingCost(r reportCharge, v ExecutionView, final *big.Rat) *big.Rat {
	if final != nil {
		return final
	}
	var f PriceSnapshot
	if json.Unmarshal([]byte(r.PriceSnapshotJSON), &f) != nil || f.Valuation == nil {
		return nil
	}
	margin := previewMargin(f.Valuation.Policy, 0, v.SupplierEstimate)
	if margin == nil {
		return nil
	}
	return margin.cost
}

func (s *financeSum) addUsage(v ExecutionView) {
	if u := v.TokenUsage; u != nil {
		s.WithUsage++
		if u.Input != nil {
			s.InputTokens += *u.Input
		}
		if u.Output != nil {
			s.OutputTokens += *u.Output
		}
		if u.CachedInput != nil {
			s.CachedTokens += *u.CachedInput
		}
	}
}

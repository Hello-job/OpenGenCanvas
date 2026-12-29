package credits

import (
	"context"
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
)

// Attempt numbers in the public audit and supplier imports are one-based like model_route_attempts.
// The internal credit route counter counts switches, starting at zero.
type CostEvidence struct {
	ID        int64     `json:"id,string"`
	ChargeID  string    `json:"chargeId"`
	Attempt   int       `json:"attempt"`
	ChannelID string    `json:"channelId"`
	Currency  string    `json:"currency"`
	Amount    string    `json:"amount"`
	Evidence  string    `json:"evidence"`
	ActorID   string    `json:"actorId"`
	Confirmed bool      `json:"confirmed"`
	CreatedAt time.Time `json:"createdAt"`
}

func (CostEvidence) TableName() string { return "supplier_cost_evidence" }

type StatementLine struct {
	Order     string `json:"order"`
	ChannelID string `json:"channelId"`
	RequestID string `json:"requestId"`
	Attempt   int    `json:"attempt"`
	Currency  string `json:"currency"`
	Amount    string `json:"amount"`
	Evidence  string `json:"evidence"`
}
type StatementInput struct {
	CSV     string          `json:"csv"`
	Lines   []StatementLine `json:"lines"`
	Preview string          `json:"preview"`
}
type StatementMatch struct {
	CostEvidence
	BusinessID string `json:"businessId"`
	Previous   string `json:"previous"`
	Status     string `json:"status"`
	Version    int64  `json:"version"`
	Latest     int64  `json:"latest"`
}
type StatementResult struct {
	Matches []StatementMatch `json:"matches"`
	Preview string           `json:"preview"`
}

func cleanEvidence(v string) bool {
	return strings.TrimSpace(v) == v && v != "" && utf8.RuneCountInString(v) <= 200 &&
		strings.IndexFunc(v, unicode.IsControl) < 0
}
func matchOrder(tx *gorm.DB, l StatementLine) (string, int, error) {
	if l.RequestID != "" {
		if !validID(l.ChannelID) || !cleanEvidence(l.RequestID) {
			return "", 0, ErrInvalid
		}
		var a []models.RouteAttempt
		if err := tx.Where("channel_model_id=? AND upstream_request_id=?", l.ChannelID, l.RequestID).
			Limit(2).Find(&a).Error; err != nil {
			return "", 0, err
		}
		if len(a) != 1 || l.Attempt != 0 && l.Attempt != a[0].Attempt {
			return "", 0, ErrConflict
		}
		if l.Order != "" && l.Order != a[0].BusinessID {
			return "", 0, ErrConflict
		}
		return a[0].BusinessID, a[0].Attempt, nil
	}
	if !cleanEvidence(l.Order) || l.Attempt < 1 {
		return "", 0, ErrInvalid
	}
	return l.Order, l.Attempt, nil
}
func findAuditOrder(tx *gorm.DB, key string, lock bool) (ExecutionCharge, error) {
	var c ExecutionCharge
	if lock {
		tx = tx.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	if validID(key) {
		tx = tx.Where("id=?", key)
	} else {
		tx = tx.Where("business_id=?", key)
	}
	err := tx.Take(&c).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return c, ErrConflict
	}
	return c, err
}
func costMatch(tx *gorm.DB, actor string, l StatementLine) (StatementMatch, error) {
	var m StatementMatch
	if !cleanEvidence(l.Evidence) || gateway.CostValue(l.Amount) == nil ||
		(l.Currency != "USD" && l.Currency != "CNY") {
		return m, ErrInvalid
	}
	key, n, err := matchOrder(tx, l)
	if err != nil {
		return m, err
	}
	c, err := findAuditOrder(tx, key, true)
	if err != nil {
		return m, err
	}
	if c.IsBudget || c.State != "uncertain" && c.State != "settled" && c.State != "released" || n > c.RouteAttempt+1 {
		return m, ErrConflict
	}
	v := executionView(c, true)
	channel := v.ChannelModelID
	if n <= c.RouteAttempt {
		var id string
		if err = tx.Table("credit_channel_reprices").Select("channel_snapshot #>> '{route,ChannelModelID}'").
			Where("charge_id=? AND attempt=?", c.ID, n-1).Scan(&id).Error; err != nil {
			return m, err
		}
		if id == "" {
			return m, ErrConflict
		}
		channel = id
	} else if b := receiptAmount(v); b != nil {
		m.Previous = b.Currency + " " + b.Amount
	}
	if l.ChannelID != "" && l.ChannelID != channel {
		return m, ErrConflict
	}
	m.BusinessID, m.Version, m.Status = c.BusinessID, c.Version, "new"
	m.CostEvidence = CostEvidence{ChargeID: c.ID, Attempt: n, ChannelID: channel, Currency: l.Currency,
		Amount: l.Amount, Evidence: l.Evidence, ActorID: actor, Confirmed: true}
	return previousCost(tx, m)
}
func previousCost(tx *gorm.DB, m StatementMatch) (StatementMatch, error) {
	var rows []CostEvidence
	q := tx.Where("charge_id=? AND attempt=? AND confirmed", m.ChargeID, m.Attempt)
	if err := q.Session(&gorm.Session{}).Order("id DESC").Limit(1).Find(&rows).Error; err != nil {
		return m, err
	}
	if len(rows) > 0 {
		m.Latest = rows[0].ID
		m.Previous = rows[0].Currency + " " + rows[0].Amount
	}
	var existing CostEvidence
	err := q.Where("evidence=?", m.Evidence).Take(&existing).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return m, nil
	}
	if err != nil {
		return m, err
	}
	if existing.Currency != m.Currency || gateway.CostValue(existing.Amount).Cmp(gateway.CostValue(m.Amount)) != 0 {
		return m, ErrConflict
	}
	m.Status = "duplicate"
	return m, nil
}

// A duplicate is never promoted over a later correction. Confirm the exact preview under
// charge locks. A mismatched batch rolls back in full and can be previewed again.
func (s *Service) SupplierStatement(ctx context.Context, actor string, in StatementInput) (StatementResult, error) {
	var out StatementResult
	if in.CSV != "" {
		if len(in.Lines) != 0 {
			return out, ErrInvalid
		}
		rows, err := statementCSV(in.CSV)
		if err != nil {
			return out, err
		}
		in.Lines = rows
	}
	if len(in.Lines) == 0 || len(in.Lines) > 200 {
		return out, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		// Serialize imports that may name the same orders using different identifiers.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(749082395)").Error; err != nil {
			return err
		}
		allOld, err := matchStatement(tx, actor, in, &out)
		if err != nil {
			return err
		}
		out.Preview = digest(out.Matches)
		if in.Preview == "" || allOld {
			return nil
		}
		if in.Preview != out.Preview {
			return ErrConflict
		}
		return saveStatement(tx, &out)
	})
	return out, err
}

type PriceStep struct {
	PriceID         string    `json:"priceId,omitempty"`
	PriceVersion    int64     `json:"priceVersion,omitempty"`
	EffectiveBPS    int64     `json:"effectiveBps,omitempty"`
	PlatformVersion int64     `json:"platformVersion,omitempty"`
	Attempt         int       `json:"attempt"`
	ChannelID       string    `json:"channelId"`
	Channel         string    `json:"channel"`
	Model           string    `json:"model"`
	Amount          *int64    `json:"amount,string"`
	Next            *int64    `json:"next,string"`
	Group           string    `json:"group"`
	Version         int64     `json:"version"`
	At              time.Time `json:"at"`
}
type OrderAudit struct {
	Order    ExecutionView  `json:"order"`
	Steps    []PriceStep    `json:"steps"`
	Evidence []CostEvidence `json:"evidence"`
}

func (s *Service) OrderAudit(ctx context.Context, actor, key string) (OrderAudit, error) {
	var out OrderAudit
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		out, err = readAudit(tx, actor, key)
		return err
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	return out, err
}

func (s *PriceStep) terms(f PriceSnapshot) {
	if f.Price != nil {
		s.PriceID, s.PriceVersion = f.Price.ID, f.Price.Version
	}
	if f.Sales != nil {
		s.Group, s.Version = f.Sales.Name, f.Sales.Version
		s.EffectiveBPS, s.PlatformVersion = f.Sales.EffectiveBPS, f.Sales.PlatformVersion
	}
}

func readAudit(tx *gorm.DB, actor, key string) (OrderAudit, error) {
	out := OrderAudit{Steps: []PriceStep{}, Evidence: []CostEvidence{}}
	if err := admin(tx, actor); err != nil {
		return out, err
	}
	c, err := findAuditOrder(tx, key, false)
	if err != nil {
		return out, err
	}
	out.Order = executionView(c, true)
	if err = tx.Where("business_id=?", c.BusinessID).Order("attempt").Find(&out.Order.Attempts).Error; err != nil {
		return out, err
	}
	if err = tx.Where("charge_id=?", c.ID).Order("id DESC").Find(&out.Evidence).Error; err != nil {
		return out, err
	}
	var old []struct {
		Attempt                        int
		PriceSnapshot, ChannelSnapshot string
		Amount, NextAmount             *int64
		CreatedAt                      time.Time
	}
	if err = tx.Table("credit_channel_reprices").Where("charge_id=?", c.ID).
		Order("attempt").Find(&old).Error; err != nil {
		return out, err
	}
	at := c.CreatedAt
	for _, r := range old {
		var f PriceSnapshot
		var ch ChannelSnapshot
		if json.Unmarshal([]byte(r.PriceSnapshot), &f) != nil || json.Unmarshal([]byte(r.ChannelSnapshot), &ch) != nil {
			return out, ErrLedger
		}
		step := PriceStep{Attempt: r.Attempt + 1, ChannelID: ch.Route.ChannelModelID, Channel: ch.Route.ChannelName,
			Model: ch.Route.UpstreamModel, Amount: r.Amount, Next: r.NextAmount, At: at}
		at = r.CreatedAt
		step.terms(f)
		out.Steps = append(out.Steps, step)
	}
	v := out.Order
	step := PriceStep{Attempt: c.RouteAttempt + 1, ChannelID: v.ChannelModelID,
		Channel: v.ChannelName,
		Model:   v.UpstreamModel, Amount: c.Amount, Group: v.SalesName, Version: v.SalesVersion, At: at}
	var f PriceSnapshot
	if json.Unmarshal([]byte(c.PriceSnapshotJSON), &f) != nil {
		return out, ErrLedger
	}
	step.terms(f)
	out.Steps = append(out.Steps, step)
	return out, nil
}

type SalesChange struct {
	ID        int64           `json:"id,string"`
	ActorID   string          `json:"actorId"`
	Subject   string          `json:"subject"`
	Revision  json.RawMessage `json:"revision"`
	CreatedAt time.Time       `json:"createdAt"`
}

func (s *Service) SalesHistory(ctx context.Context, actor, subject string, offset int) ([]SalesChange, error) {
	out := []SalesChange{}
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return nil, err
	}
	if len(subject) > 200 || offset < 0 {
		return nil, ErrInvalid
	}
	if subject != "" {
		tx = tx.Where("subject=?", subject)
	}
	err := tx.Table("sales_changes").Order("id DESC").Offset(offset).Limit(21).Find(&out).Error
	return out, err
}

func statementCSV(s string) ([]StatementLine, error) {
	r := csv.NewReader(strings.NewReader(strings.TrimPrefix(s, "\ufeff")))
	r.FieldsPerRecord = 7
	rows, err := r.ReadAll()
	if err != nil || len(rows) < 2 ||
		strings.Join(rows[0], ",") != "order,attempt,channelId,requestId,currency,amount,evidence" {
		return nil, ErrInvalid
	}
	var out []StatementLine
	for i, v := range rows[1:] {
		n := 0
		if v[1] != "" {
			n, err = strconv.Atoi(v[1])
			if err != nil {
				return nil, &StatementError{i + 1, ErrInvalid}
			}
		}
		out = append(out, StatementLine{Order: v[0], Attempt: n, ChannelID: v[2], RequestID: v[3],
			Currency: v[4], Amount: v[5], Evidence: v[6]})
	}
	return out, nil
}

type StatementError struct {
	Row   int
	Cause error
}

func (e *StatementError) Error() string { return e.Cause.Error() }
func (e *StatementError) Unwrap() error { return e.Cause }

func matchStatement(tx *gorm.DB, actor string, in StatementInput, out *StatementResult) (bool, error) {
	seen := map[struct {
		id string
		n  int
	}]bool{}
	allOld := true
	for i, l := range in.Lines {
		m, err := costMatch(tx, actor, l)
		if errors.Is(err, ErrInvalid) || errors.Is(err, ErrConflict) {
			return false, &StatementError{i + 1, err}
		}
		if err != nil {
			return false, err
		}
		k := struct {
			id string
			n  int
		}{m.ChargeID, m.Attempt}
		if seen[k] {
			return false, &StatementError{i + 1, ErrInvalid}
		}
		seen[k] = true
		allOld = allOld && m.Status == "duplicate"
		out.Matches = append(out.Matches, m)
	}
	return allOld, nil
}

func saveStatement(tx *gorm.DB, out *StatementResult) error {
	for i := range out.Matches {
		m := &out.Matches[i]
		if m.Status == "duplicate" {
			continue
		}
		if err := tx.Create(&m.CostEvidence).Error; err != nil {
			return err
		}
		m.Status = "saved"
	}
	return nil
}

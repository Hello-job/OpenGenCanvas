package credits

import (
	"context"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

type ReviewInput struct {
	RequestID string `json:"requestId"`
	Version   int64  `json:"version"`
	Evidence  string `json:"evidence"`
}

type ReviewEntry struct {
	ActorID   string    `json:"actorId"`
	Evidence  string    `json:"evidence"`
	State     string    `json:"state"`
	CreatedAt time.Time `json:"createdAt"`
}

type ReviewFilter struct {
	Orders  bool
	Minutes int
	Owner   string
}

const reviewEvents = "(event_key LIKE 'review:%' OR event_key LIKE 'reconcile:%')"
const outstanding = "EXISTS (SELECT 1 FROM credit_reservations r " +
	"WHERE r.business_id=credit_execution_charges.business_id " +
	"AND r.state IN ('reserved','uncertain') AND r.amount>0)"

func (s *Service) ReviewExecutions(ctx context.Context, actor, id, cursor, state string,
	f ReviewFilter) (ExecutionPage, error) {
	if f.Minutes < 0 || f.Minutes > 5256000 || f.Owner != "" && f.Owner != "mine" && f.Owner != "unassigned" {
		return ExecutionPage{}, ErrInvalid
	}
	return s.executions(ctx, actor, id, cursor, state, true, f)
}

func filterReview(q *gorm.DB, actor string, f ReviewFilter, now time.Time, out *ExecutionPage) (*gorm.DB, error) {
	var count int64
	err := q.Session(&gorm.Session{}).Model(&ExecutionCharge{}).Where(outstanding).
		Where("created_at<=?", now.Add(-24*time.Hour)).Count(&count).Error
	if err != nil {
		return nil, err
	}
	out.OverdueCount = &count
	if f.Minutes > 0 {
		q = q.Where(outstanding).Where("created_at<=?", now.Add(-time.Duration(f.Minutes)*time.Minute))
	}
	latest := "(SELECT actor_id FROM credit_execution_events WHERE charge_id=credit_execution_charges.id AND " +
		reviewEvents + " ORDER BY id DESC LIMIT 1)"
	switch f.Owner {
	case "mine":
		q = q.Where(latest+"=?", actor)
	case "unassigned":
		q = q.Where(latest + " IS NULL")
	}
	return q, nil
}

func attachReviews(tx *gorm.DB, items []ExecutionView, now time.Time, admin bool) error {
	ids := make([]string, 0, len(items))
	byID := map[string]*ExecutionView{}
	for i := range items {
		v := &items[i]
		ids = append(ids, v.ID)
		byID[v.ID] = v
	}
	if len(ids) == 0 {
		return nil
	}
	var holds []struct {
		ID, Unit         string
		Amount, Consumed int64
		State            string
	}
	err := tx.Table("credit_execution_charges c").Select("c.id,q.unit,r.amount,r.consumed,r.state").
		Joins("LEFT JOIN credit_quotes q ON q.id=c.quote_id").
		Joins("LEFT JOIN credit_reservations r ON r.business_id=c.business_id").
		Where("c.id IN ?", ids).Scan(&holds).Error
	if err != nil {
		return err
	}
	for _, h := range holds {
		v := byID[h.ID]
		v.PricingUnit = h.Unit
		if h.State == "" {
			continue
		}
		if h.State == "settled" || h.State == "released" {
			released := h.Amount - h.Consumed
			v.ReleasedAmount = minorText(&released)
			continue
		}
		minutes := max(int64(0), int64(now.Sub(v.CreatedAt)/time.Minute))
		if admin && h.Amount > 0 {
			v.HeldMinutes = &minutes
		}
		v.HeldAmount = minorText(&h.Amount)
	}
	if !admin {
		return nil
	}
	var events []ExecutionEvent
	if err := tx.Where("charge_id IN ?", ids).Where(reviewEvents).Order("id DESC").Find(&events).Error; err != nil {
		return err
	}
	for _, e := range events {
		v := byID[e.ChargeID]
		v.Reviews = append(v.Reviews, ReviewEntry{ActorID: e.ActorID, Evidence: e.Reason,
			State: e.State, CreatedAt: e.CreatedAt})
	}
	return nil
}

// The latest reviewer owns follow-up. Taking a case records evidence without
// changing the state, releasing the hold, or contacting the supplier.
func (s *Service) Review(ctx context.Context, actor, id string, in ReviewInput) (ExecutionView, error) {
	var out ExecutionView
	if !validID(id) || !validID(in.RequestID) || in.Version < 1 || strings.TrimSpace(in.Evidence) != in.Evidence ||
		len([]rune(in.Evidence)) < 1 || len([]rune(in.Evidence)) > 200 || strings.ContainsAny(in.Evidence, "\x00\r\n") {
		return out, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		c, err := lockReview(tx, actor, id, in.RequestID)
		if err != nil {
			return err
		}
		key := "review:" + in.RequestID
		var old ExecutionEvent
		err = tx.First(&old, "actor_id=? AND event_key=?", actor, key).Error
		switch {
		case err == nil:
			if old.ChargeID != id || old.RequestHash != digest(in) {
				return ErrConflict
			}
		case !errors.Is(err, gorm.ErrRecordNotFound):
			return err
		case c.Version != in.Version || !reviewable(c):
			return ErrConflict
		default:
			if err := updateExecution(tx, &c, key, in.Evidence, actor, digest(in), map[string]any{}); err != nil {
				return err
			}
		}
		items := []ExecutionView{executionView(c, true)}
		if err := attachReviews(tx, items, time.Now(), true); err != nil {
			return err
		}
		out = items[0]
		return nil
	})
	return out, err
}

func reviewable(c ExecutionCharge) bool {
	return c.State == "reserved" || c.State == "uncertain" ||
		!c.IsBudget && (c.State == "settled" || c.State == "released")
}
func lockReview(tx *gorm.DB, actor, id, requestID string) (ExecutionCharge, error) {
	var c ExecutionCharge
	if err := admin(tx, actor); err != nil {
		return c, err
	}
	if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,107))", actor+":"+requestID).Error; err != nil {
		return c, err
	}
	if err := tx.First(&c, "id=?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return c, scope.ErrNotFound
		}
		return c, err
	}
	err := lockExecutionRow(tx, &c)
	return c, err
}

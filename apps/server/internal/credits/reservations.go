package credits

import (
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/scope"
	"strings"
)

// ReserveTx reserves a previously stored quote inside a business transaction.
// The caller must first revalidate the exact task input against inputHash.
func ReserveTx(tx *gorm.DB, actor, quoteID, inputHash, businessID string, usePool bool) (Reservation, error) {
	if !validID(quoteID) || !validID(businessID) {
		return Reservation{}, ErrInvalid
	}
	var q Quote
	if e := tx.First(&q, "id=? AND actor_id=?", quoteID, actor).Error; e != nil {
		return Reservation{}, ErrQuote
	}
	if q.InputHash != inputHash {
		return Reservation{}, ErrQuote
	}
	return reserveQuoteTx(tx, q, businessID, usePool)
}

func reserveQuoteTx(tx *gorm.DB, q Quote, businessID string, usePool bool) (Reservation, error) {
	var out Reservation
	p, e := scope.Resolve(tx, q.ActorID, q.ScopeID, scope.Write)
	if e != nil {
		return out, e
	}
	if e = lock(tx, q.ScopeID); e != nil {
		return out, e
	}
	e = tx.First(&out, "business_id=?", businessID).Error
	if e == nil {
		if out.QuoteID != q.ID || out.ActorID != q.ActorID {
			return out, ErrQuote
		}
		return out, nil
	}
	if !errors.Is(e, gorm.ErrRecordNotFound) {
		return out, e
	}
	now, e := dbNow(tx)
	if e != nil {
		return out, e
	}
	if !q.ExpiresAt.After(now) {
		return out, ErrQuote
	}
	member := ""
	if p.Kind == "team" && !usePool {
		member = q.ActorID
	}
	if p.Kind == "team" && usePool && !p.Permissions.ManageMembers {
		return out, ErrForbidden
	}
	st, e := state(tx, q.ScopeID)
	if e != nil {
		return out, e
	}
	a, e := account(tx, q.ScopeID, member)
	if e != nil {
		return out, e
	}
	out = Reservation{
		ID: newID(), BusinessID: businessID, QuoteID: q.ID, ScopeID: q.ScopeID,
		ActorID: q.ActorID, AccountID: a.ID, Amount: q.Amount, State: "reserved",
	}
	if e = tx.Create(&out).Error; e != nil {
		return out, e
	}
	requestHash := digest([]string{q.ID, q.InputHash, businessID})
	entry := Entry{AccountID: a.ID, AvailableDelta: -q.Amount, ReservedDelta: q.Amount}
	_, e = operation(tx, &st, q.ActorID, "reserve:"+businessID, requestHash, "reserve", "任务积分预留", entry)
	return out, e
}

// lockAcceptedScope follows the team -> ledger order of membership mutations.
// Settlement works after the original actor loses access.
func lockAcceptedScope(tx *gorm.DB, scopeID string) error {
	if teamID, team := strings.CutPrefix(scopeID, "team:"); team {
		var t scope.Team
		if e := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&t, "id=?", teamID).Error; e != nil {
			return e
		}
	}
	return lock(tx, scopeID)
}

func accepted(tx *gorm.DB, business string) (Reservation, State, error) {
	var r Reservation
	if e := tx.First(&r, "business_id=?", business).Error; e != nil {
		return r, State{}, e
	}
	if e := lockAcceptedScope(tx, r.ScopeID); e != nil {
		return r, State{}, e
	}
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&r, "id=?", r.ID).Error; e != nil {
		return r, State{}, e
	}
	st, e := state(tx, r.ScopeID)
	return r, st, e
}
func releaseDestination(tx *gorm.DB, r Reservation) (string, error) {
	var a Account
	if e := tx.First(&a, "id=?", r.AccountID).Error; e != nil {
		return "", e
	}
	if a.MemberID == "" {
		return a.ID, nil
	}
	var n int64
	if e := tx.Table("team_members").Where("team_id=? AND user_id=? AND active AND role IN ('admin','editor')", strings.TrimPrefix(r.ScopeID, "team:"), a.MemberID).Count(&n).Error; e != nil {
		return "", e
	}
	if n > 0 {
		return a.ID, nil
	}
	pool, e := account(tx, r.ScopeID, "")
	return pool.ID, e
}

// ResolveTx records known consumption or releases a known unsubmitted/failed
// charge. Unknown upstream outcomes must use MarkUncertainTx instead.
func ResolveTx(tx *gorm.DB, business string, consumed int64) (Reservation, error) {
	r, st, e := accepted(tx, business)
	if e != nil {
		return r, e
	}
	if consumed < 0 || consumed > r.Amount {
		return r, ErrInvalid
	}
	if r.State == "settled" || r.State == "released" {
		if consumed != r.Consumed {
			return r, ErrConflict
		}
		return r, nil
	}
	dest, e := releaseDestination(tx, r)
	if e != nil {
		return r, e
	}
	kind := "settle"
	status := "settled"
	if consumed == 0 {
		kind = "release"
		status = "released"
	}
	_, e = operation(tx, &st, r.ActorID, "resolve:"+business, digest([]any{business, consumed}), kind, "任务积分结算", Entry{AccountID: r.AccountID, ReservedDelta: -r.Amount}, Entry{AccountID: dest, AvailableDelta: r.Amount - consumed})
	if e != nil {
		return r, e
	}
	e = tx.Model(&r).Updates(map[string]any{"state": status, "consumed": consumed}).Error
	r.State, r.Consumed = status, consumed
	return r, e
}
func MarkUncertainTx(tx *gorm.DB, business string) error {
	r, st, e := accepted(tx, business)
	if e != nil {
		return e
	}
	if r.State != "reserved" {
		return nil
	}
	if _, e = operation(tx, &st, r.ActorID, "uncertain:"+business, digest(business), "uncertain", "上游结果待核对"); e != nil {
		return e
	}
	return tx.Model(&r).Update("state", "uncertain").Error
}

// RefundTx appends a bounded compensating operation; it never rewrites settled
// entries. The caller supplies an authorized, stable compensation ID.
func RefundTx(tx *gorm.DB, business, actor, request, reason string, units int64) (Reservation, error) {
	r, st, e := accepted(tx, business)
	if e != nil {
		return r, e
	}
	if !validID(request) || units <= 0 || strings.TrimSpace(reason) == "" || len([]rune(reason)) > 200 {
		return r, ErrInvalid
	}
	hash := digest([]any{business, units, reason})
	if _, ok, e := replay(tx, actor, request, hash); ok || e != nil {
		return r, e
	}
	if units > r.Consumed-r.Refunded || r.State != "settled" {
		return r, ErrInvalid
	}
	dest, e := releaseDestination(tx, r)
	if e != nil {
		return r, e
	}
	if _, e = operation(tx, &st, actor, request, hash, "refund", reason, Entry{AccountID: dest, AvailableDelta: units}); e != nil {
		return r, e
	}
	e = tx.Model(&r).Update("refunded", r.Refunded+units).Error
	r.Refunded += units
	return r, e
}

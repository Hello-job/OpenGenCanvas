package credits

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/access"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/scope"
	"strings"
	"time"
	"unicode/utf8"
)

func admin(tx *gorm.DB, actor string) error {
	err := access.Admin(tx, actor)
	if errors.Is(err, auth.ErrForbidden) {
		return ErrForbidden
	}
	return err
}
func lock(tx *gorm.DB, id string) error {
	return tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,106))", id).Error
}
func state(tx *gorm.DB, id string) (State, error) {
	row := State{ScopeID: id, Version: 1}
	if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; e != nil {
		return row, e
	}
	e := tx.First(&row, "scope_id=?", id).Error
	return row, e
}
func account(tx *gorm.DB, id, member string) (Account, error) {
	a := Account{ID: id + "|" + member, ScopeID: id, MemberID: member}
	if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&a).Error; e != nil {
		return a, e
	}
	e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&a, "id=?", a.ID).Error
	return a, e
}
func integrity(tx *gorm.DB, a Account) error {
	var sums struct {
		Available int64
		Reserved  int64
	}
	if e := tx.Model(&Entry{}).Select("COALESCE(SUM(available_delta),0) AS available,COALESCE(SUM(reserved_delta),0) AS reserved").Where("account_id=?", a.ID).Scan(&sums).Error; e != nil {
		return e
	}
	if sums.Available != a.Available || sums.Reserved != a.Reserved {
		return ErrLedger
	}
	return nil
}

// Verify all visible balances in one grouped scan while holding the same scope lock.
func verifyAccounts(tx *gorm.DB, accounts []Account) error {
	if len(accounts) == 0 {
		return nil
	}
	ids := make([]string, len(accounts))
	for i, a := range accounts {
		ids[i] = a.ID
	}
	var totals []struct {
		AccountID           string
		Available, Reserved int64
	}
	if err := tx.Model(&Entry{}).
		Select("account_id,SUM(available_delta) AS available,SUM(reserved_delta) AS reserved").
		Where("account_id IN ?", ids).
		Group(
			"account_id",
		).Scan(&totals).Error; err != nil {
		return err
	}
	sums := map[string][2]int64{}
	for _, row := range totals {
		sums[row.AccountID] = [2]int64{row.Available, row.Reserved}
	}
	for _, a := range accounts {
		if sums[a.ID] != [2]int64{a.Available, a.Reserved} {
			return ErrLedger
		}
	}
	return nil
}
func digest(v any) string {
	raw, _ := json.Marshal(v)
	h := sha256.Sum256(raw)
	return hex.EncodeToString(h[:])
}
func replay(tx *gorm.DB, actor, request, hash string) (Operation, bool, error) {
	var op Operation
	e := tx.First(&op, "actor_id=? AND request_id=?", actor, request).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return op, false, nil
	}
	if e != nil {
		return op, false, e
	}
	if op.RequestHash != hash {
		return op, false, ErrConflict
	}
	return op, true, nil
}
func operation(tx *gorm.DB, st *State, actor, request, hash, kind, reason string, deltas ...Entry) (Operation, error) {
	var increase int64
	for _, d := range deltas {
		increase += d.AvailableDelta + d.ReservedDelta
	}
	if increase > 0 {
		var total int64
		if e := tx.Model(&Account{}).Select("COALESCE(SUM(available+reserved),0)").Where("scope_id=?", st.ScopeID).Scan(&total).Error; e != nil {
			return Operation{}, e
		}
		if increase > MaxAmount || total > MaxAmount-increase {
			return Operation{}, ErrInvalid
		}
	}
	op := Operation{ID: newID(), ScopeID: st.ScopeID, ActorID: actor, RequestID: request, RequestHash: hash, Kind: kind, Reason: reason, Version: st.Version + 1}
	if e := tx.Create(&op).Error; e != nil {
		return op, e
	}
	for _, d := range deltas {
		if d.AvailableDelta == 0 && d.ReservedDelta == 0 {
			continue
		}
		var a Account
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&a, "id=?", d.AccountID).Error; e != nil {
			return op, e
		}
		if e := integrity(tx, a); e != nil {
			return op, e
		}
		av, res := a.Available+d.AvailableDelta, a.Reserved+d.ReservedDelta
		if av < 0 || res < 0 {
			return op, ErrFunds
		}
		if av > MaxAmount || res > MaxAmount {
			return op, ErrInvalid
		}
		if e := tx.Model(&a).Updates(map[string]any{"available": av, "reserved": res}).Error; e != nil {
			return op, e
		}
		d.OperationID = op.ID
		if e := tx.Create(&d).Error; e != nil {
			return op, e
		}
	}
	if e := tx.Model(st).Update("version", op.Version).Error; e != nil {
		return op, e
	}
	st.Version = op.Version
	return op, nil
}
func (s *Service) Overview(ctx context.Context, actor, id string, asAdmin bool) (Overview, error) {
	result := Overview{ScopeID: id, Accounts: []Account{}}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		manage, e := overviewAccess(tx, actor, id, asAdmin)
		if e != nil {
			return e
		}
		policy, e := platform.Read(tx)
		if e != nil {
			return e
		}
		result.BillingMode = policy.Policy.CreditBillingMode
		if !asAdmin {
			g, err := sales.ForUser(tx, actor)
			if err != nil {
				return err
			}
			result.SalesName = g.Name
			result.SalesMultiplier = g.MultiplierBPS
		}
		if e := lock(tx, id); e != nil {
			return e
		}
		st, e := state(tx, id)
		if e != nil {
			return e
		}
		member := ""
		if strings.HasPrefix(id, "team:") && !asAdmin {
			member = actor
		}
		if _, e = account(tx, id, member); e != nil {
			return e
		}
		if manage {
			if _, e = account(tx, id, ""); e != nil {
				return e
			}
		}
		q := tx.Table("credit_accounts a").Select("a.*,COALESCE(u.email,'') AS email").Joins("LEFT JOIN users u ON u.id=a.member_id").Where("a.scope_id=?", id)
		if !manage {
			q = q.Where("a.member_id=?", actor)
		}
		if e = q.Order("a.member_id").Scan(&result.Accounts).Error; e != nil {
			return e
		}
		if err := verifyAccounts(tx, result.Accounts); err != nil {
			return err
		}
		result.Version, result.CanManage = st.Version, manage
		return nil
	})
	return result, e
}

func overviewAccess(tx *gorm.DB, actor, id string, asAdmin bool) (bool, error) {
	if !asAdmin {
		p, err := scope.Resolve(tx, actor, id, scope.Read)
		return p.Kind == "personal" || p.Permissions.ManageMembers, err
	}
	if err := admin(tx, actor); err != nil {
		return false, err
	}
	var exists scope.Scope
	if err := tx.First(&exists, "id=?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return false, scope.ErrNotFound
		}
		return false, err
	}
	return true, nil
}
func (s *Service) Mutate(ctx context.Context, actor, id string, in Mutation, adjust bool) (Operation, error) {
	var result Operation
	n, e := amount(in.Amount, true)
	if e != nil || n == 0 || !validID(in.RequestID) || in.Version < 1 || !utf8.ValidString(in.Reason) || strings.TrimSpace(in.Reason) != in.Reason || len([]rune(in.Reason)) < 1 || len([]rune(in.Reason)) > 200 {
		return result, ErrInvalid
	}
	if (adjust && in.MemberID != "") || (!adjust && in.MemberID == "") {
		return result, ErrInvalid
	}
	hash := digest(struct {
		Scope  string
		Adjust bool
		Input  Mutation
	}{id, adjust, in})
	e = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if adjust {
			if e := admin(tx, actor); e != nil {
				return e
			}
			var sc scope.Scope
			if e := tx.First(&sc, "id=?", id).Error; e != nil {
				return scope.ErrNotFound
			}
			if sc.TeamID != nil {
				var t scope.Team
				if e := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&t, "id=?", *sc.TeamID).Error; e != nil {
					return e
				}
				if t.Archived {
					return scope.ErrArchived
				}
			}
		} else {
			p, e := scope.Resolve(tx, actor, id, scope.ManageMembers)
			if e != nil {
				return e
			}
			if p.Kind != "team" {
				return ErrInvalid
			}
		}
		// A global actor request lock prevents the same request ID racing across scopes.
		if e := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,107))", actor+":"+in.RequestID).Error; e != nil {
			return e
		}
		if e := lock(tx, id); e != nil {
			return e
		}
		old, ok, e := replay(tx, actor, in.RequestID, hash)
		if e != nil {
			return e
		}
		if ok {
			result = old
			return nil
		}
		st, e := state(tx, id)
		if e != nil {
			return e
		}
		if st.Version != in.Version {
			return ErrConflict
		}
		pool, e := account(tx, id, "")
		if e != nil {
			return e
		}
		if adjust {

			result, e = operation(tx, &st, actor, in.RequestID, hash, "adjust", in.Reason, Entry{AccountID: pool.ID, AvailableDelta: n})
			return e
		}
		// Allocation requires an active writable target; reclaim also works for past members.
		if n > 0 {
			var target struct{ ID string }
			if e = tx.Table("team_members m").Select("m.user_id AS id").Joins("JOIN users u ON u.id=m.user_id").Where("m.team_id=? AND m.user_id=? AND m.active AND m.role IN ('admin','editor') AND NOT u.disabled", strings.TrimPrefix(id, "team:"), in.MemberID).Take(&target).Error; e != nil {
				if errors.Is(e, gorm.ErrRecordNotFound) {
					return ErrInvalid
				}
				return e
			}
		} else {
			var count int64
			if e = tx.Model(&Account{}).Where("scope_id=? AND member_id=?", id, in.MemberID).Count(&count).Error; e != nil {
				return e
			}
			if count == 0 {
				return ErrInvalid
			}
		}
		target, e := account(tx, id, in.MemberID)
		if e != nil {
			return e
		}
		kind := "allocate"
		if n < 0 {
			kind = "reclaim"
		}
		result, e = operation(tx, &st, actor, in.RequestID, hash, kind, in.Reason, Entry{AccountID: pool.ID, AvailableDelta: -n}, Entry{AccountID: target.ID, AvailableDelta: n})
		return e
	})
	return result, e
}

// ReclaimMemberTx runs after the membership change under the caller's team row
// lock. Available credit returns to the pool; accepted reservations are retained.
func ReclaimMemberTx(tx *gorm.DB, actor, team, member string, version int64) error {
	id := scope.TeamID(team)
	if e := lock(tx, id); e != nil {
		return e
	}
	var a Account
	e := tx.First(&a, "scope_id=? AND member_id=?", id, member).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return nil
	}
	if e != nil {
		return e
	}
	if a.Available == 0 {
		return integrity(tx, a)
	}
	st, e := state(tx, id)
	if e != nil {
		return e
	}
	pool, e := account(tx, id, "")
	if e != nil {
		return e
	}
	request := digest([]any{"member", id, member, version})
	_, e = operation(tx, &st, actor, request, request, "member_removed", "成员失去编辑权限", Entry{AccountID: a.ID, AvailableDelta: -a.Available}, Entry{AccountID: pool.ID, AvailableDelta: a.Available})
	return e
}
func (s *Service) Statements(ctx context.Context, actor, id string, offset int, asAdmin bool) ([]Statement, error) {
	rows := []Statement{}
	if offset < 0 || offset > 1000000 {
		return rows, ErrInvalid
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		manage := asAdmin
		if asAdmin {
			if e := admin(tx, actor); e != nil {
				return e
			}
		} else {
			p, e := scope.Resolve(tx, actor, id, scope.Read)
			if e != nil {
				return e
			}
			manage = p.Kind == "personal" || p.Permissions.ManageMembers
		}
		q := tx.Model(&Operation{}).Where("scope_id=?", id)
		if !manage {
			q = q.Where("id IN (SELECT operation_id FROM credit_entries WHERE account_id=?)", id+"|"+actor)
		}
		var ops []Operation
		if e := q.Order("created_at DESC,id DESC").Offset(offset).Limit(50).Find(&ops).Error; e != nil {
			return e
		}
		if len(ops) == 0 {
			return nil
		}
		ids := make([]string, len(ops))
		byID := map[string]int{}
		for i, op := range ops {
			ids[i] = op.ID
			byID[op.ID] = i
			rows = append(rows, Statement{Operation: op, Entries: []Entry{}})
		}
		var entries []Entry
		detail := tx.Where("operation_id IN ?", ids)
		if !manage {
			detail = detail.Where("account_id=?", id+"|"+actor)
		}
		if err := detail.Order("id").Find(&entries).Error; err != nil {
			return err
		}
		for _, entry := range entries {
			index := byID[entry.OperationID]
			rows[index].Entries = append(rows[index].Entries, entry)
		}
		return nil
	})
	return rows, e
}
func (s *Service) Scopes(ctx context.Context, actor, search string, offset int) (ScopePage, error) {
	out := ScopePage{Items: []ScopeBalance{}}
	if offset < 0 || offset > 1000000 || len(search) > 100 {
		return out, ErrInvalid
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := admin(tx, actor); e != nil {
			return e
		}
		q := tx.Table("resource_scopes s").Joins("LEFT JOIN teams t ON t.id=s.team_id").Joins("LEFT JOIN users u ON u.id=s.user_id")
		if search != "" {
			q = q.Where("COALESCE(t.name,u.email,'') ILIKE ?", "%"+strings.ReplaceAll(strings.ReplaceAll(strings.ReplaceAll(search, "\\", "\\\\"), "%", "\\%"), "_", "\\_")+"%")
		}
		if e := q.Count(&out.Total).Error; e != nil {
			return e
		}
		return q.Select("s.id AS scope_id,s.kind,COALESCE(t.name,u.email,'') AS name,COALESCE((SELECT SUM(available) FROM credit_accounts WHERE scope_id=s.id),0) AS available,COALESCE((SELECT SUM(reserved) FROM credit_accounts WHERE scope_id=s.id),0) AS reserved").Order("s.kind,s.id").Offset(offset).Limit(20).Scan(&out.Items).Error
	})
	return out, e
}
func dbNow(tx *gorm.DB) (time.Time, error) {
	var t time.Time
	e := tx.Raw("SELECT clock_timestamp()").Scan(&t).Error
	return t, e
}

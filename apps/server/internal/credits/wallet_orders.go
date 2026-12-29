package credits

import (
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
	"strings"
	"time"
)

// Group before pagination. Only the same payer and initiating user may share a
// group. Older, unlinked orders and charges in other scopes remain standalone.
func walletOrderQuery(q *gorm.DB, state string) *gorm.DB {
	const same = " AND rel.scope_id=credit_execution_charges.scope_id" +
		" AND rel.actor_id=credit_execution_charges.actor_id"
	q = q.Where(
		"parent_business_id IS NULL OR NOT EXISTS (SELECT 1 FROM credit_execution_charges" +
			" rel WHERE rel.is_budget AND rel.business_id=credit_execution_charges.parent_business_id" + same + ")",
	)
	if state == "" {
		return q
	}
	sub := q.Session(&gorm.Session{NewDB: true}).Table("credit_execution_charges rel").Select("1").
		Where("rel.parent_business_id=credit_execution_charges.business_id" + same)
	return q.Where(
		filterExecutionState(
			q.Session(&gorm.Session{NewDB: true}),
			state,
		).Or("is_budget AND EXISTS (?)", filterExecutionState(sub, state)))
}

// A held root can block on an uncertain leaf that has no hold of its own.
// Attach only that actionable subset to the administrator's age-filtered list.
func attachOrderDetails(tx *gorm.DB, items []ExecutionView, actor string, admin bool, now time.Time) error {
	parents := map[string]*ExecutionView{}
	ids := []string{}
	for i := range items {
		if !items[i].IsBudget {
			continue
		}
		ids = append(ids, items[i].BusinessID)
		parents[items[i].BusinessID] = &items[i]
	}
	if len(ids) == 0 {
		return nil
	}
	if !admin {
		if err := attachAgentLinks(tx, actor, parents); err != nil {
			return err
		}
	}
	var rows []ExecutionCharge
	q := tx.Where("parent_business_id IN ?", ids)
	if admin {
		q = q.Where("state='uncertain' AND NOT is_budget AND kind='agent_model'")
	}
	if err := q.Order("created_at,id").Find(&rows).Error; err != nil {
		return err
	}
	views := make([]ExecutionView, 0, len(rows))
	for _, r := range rows {
		p := parents[*r.ParentBusinessID]
		if p == nil || p.ScopeID != r.ScopeID || p.ActorID != r.ActorID {
			continue
		}
		v := executionView(r, admin)
		if !admin && actor == r.ActorID && r.Kind == "agent_model" {
			usage := readTokenUsage(r.Usage)
			if usage.Input != nil || usage.Output != nil {
				v.TokenUsage = &usage
			}
		}
		views = append(views, v)
	}
	if err := attachReviews(tx, views, now, false); err != nil {
		return err
	}
	for i := range views {
		v := views[i]
		p := parents[*v.ParentBusinessID]
		p.Details = append(p.Details, v)
	}
	return nil
}

// The link is a navigation hint for the owner's ordinary personal sessions.
// Session reads still go through the Agent scope and canvas checks.
func attachAgentLinks(tx *gorm.DB, actor string, parents map[string]*ExecutionView) error {
	personal := scope.PersonalID(actor)
	ids := []string{}
	for business, p := range parents {
		id, ok := strings.CutPrefix(business, "run:")
		if ok && validID(id) && p.ActorID == actor && p.ScopeID == personal {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var links []struct{ ID, SessionID, CanvasID string }
	err := tx.Table("agent_runs r").Select("r.id,s.id AS session_id,s.canvas_id").
		Joins("JOIN agent_sessions s ON s.id=r.session_id AND s.user_id=r.user_id").
		Where("r.user_id=? AND r.id IN ? AND NOT s.internal AND NOT s.scope_conflict", actor, ids).
		Where("s.studio_project_id IS NULL AND s.director_canvas_id IS NULL AND s.video_reverse_asset_id IS NULL").
		Where(
			"s.canvas_id IS NULL OR EXISTS (SELECT 1 FROM canvases a WHERE a.id=s.canvas_id AND a.scope_id=?)",
			personal,
		).
		Scan(&links).Error
	if err != nil {
		return err
	}
	for _, link := range links {
		if p := parents["run:"+link.ID]; p != nil {
			p.AgentSessionID, p.AgentCanvasID = link.SessionID, link.CanvasID
		}
	}
	return nil
}

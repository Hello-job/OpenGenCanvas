package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const maxTodos = 32

type Todo struct {
	ID               string     `json:"id" gorm:"primaryKey"`
	SessionID        string     `json:"sessionId"`
	Title            string     `json:"title"`
	Status           string     `json:"status"`
	Position         int        `json:"position"`
	Version          int64      `json:"version"`
	Attempt          int        `json:"attempt"`
	AgentID          string     `json:"agentId"`
	RequiresArtifact bool       `json:"requiresArtifact"`
	DependsOn        []string   `json:"dependsOn" gorm:"serializer:json;type:jsonb"`
	Summary          string     `json:"summary"`
	ArtifactID       *string    `json:"artifactId"`
	CreatedRunID     string     `json:"createdRunId"`
	UpdatedRunID     string     `json:"updatedRunId"`
	ActiveRunID      *string    `json:"activeRunId"`
	LastStepID       *int64     `json:"lastStepId"`
	StartedAt        *time.Time `json:"startedAt"`
	FinishedAt       *time.Time `json:"finishedAt"`
	CreatedAt        time.Time  `json:"createdAt"`
	UpdatedAt        time.Time  `json:"updatedAt"`
}

func (Todo) TableName() string { return "agent_todos" }

type TodoList struct {
	SessionID   string  `json:"sessionId"`
	Revision    int64   `json:"revision"`
	EventRunID  *string `json:"eventRunId"`
	EventCursor int64   `json:"eventCursor"`
	Items       []Todo  `json:"items"`
}

type todoChange struct {
	TaskID           string    `json:"taskId"`
	Title            *string   `json:"title"`
	Status           *string   `json:"status"`
	Position         *int      `json:"position"`
	RequiresArtifact *bool     `json:"requiresArtifact"`
	DependsOn        *[]string `json:"dependsOn"`
	Summary          *string   `json:"summary"`
	ArtifactID       *string   `json:"artifactId"`
}
type todoUpdate struct {
	ExpectedRevision *int64       `json:"expectedRevision"`
	Reason           string       `json:"reason"`
	Changes          []todoChange `json:"changes"`
}

// Writers lock run first, then session; readers only lock session. Todo revision is
// independent of the session's conversational revision and cannot change Accept CAS.
func readTodos(tx *gorm.DB, session Session) (TodoList, error) {
	list := TodoList{SessionID: session.ID, Revision: session.TodoRevision, EventRunID: session.TodoRunID, EventCursor: session.TodoEventCursor, Items: []Todo{}}
	e := tx.Where("session_id = ?", session.ID).Order("position,id").Find(&list.Items).Error
	return list, e
}
func (s *Service) Todos(ctx context.Context, user, sid string) (TodoList, error) {
	var list TodoList
	if !validID(sid) {
		return list, ErrNotFound
	}
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := userActive(tx, user); e != nil {
			return e
		}
		var session Session
		if e := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&session, "id = ? AND user_id = ?", sid, user).Error; e != nil {
			return lookup(e)
		}
		var e error
		list, e = readTodos(tx, session)
		return e
	})
	return list, e
}
func todoFailure(code string) error { return errors.New(code) }
func todoCode(e error) string {
	if e == nil {
		return ""
	}
	switch e.Error() {
	case "invalid_tool_arguments", "todo_revision_conflict", "todo_not_found", "todo_limit", "todo_invalid_transition", "todo_dependency_invalid", "todo_dependency_cycle", "todo_dependency_incomplete", "todo_already_active", "todo_artifact_required", "todo_artifact_invalid", "todo_position_invalid":
		return e.Error()
	}
	return ""
}
func validTodoText(v string, maxBytes int) bool {
	return utf8.ValidString(v) && len(v) <= maxBytes && strings.TrimSpace(v) != ""
}

func (s *Service) todoTool(tx *gorm.DB, r *Run, step *Step, name string, args json.RawMessage) (any, string, error) {
	var session Session
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&session, "id = ? AND user_id = ?", r.SessionID, r.UserID).Error; e != nil {
		return nil, "", e
	}
	list, e := readTodos(tx, session)
	if e != nil {
		return nil, "", e
	}
	if name == "get_todo_list" {
		if decodeArgs(args, &struct{}{}) != nil {
			return nil, "invalid_tool_arguments", nil
		}
		return list, "", nil
	}
	in, e := decodeTodoUpdate(args)
	if e != nil {
		return todoFailureDetails(e, ""), todoCode(e), nil
	}
	if *in.ExpectedRevision != list.Revision {
		return map[string]any{"error": "todo_revision_conflict", "revision": list.Revision}, "todo_revision_conflict", nil
	}
	original := make(map[string]Todo, len(list.Items))
	items := make(map[string]Todo, len(list.Items))
	for _, item := range list.Items {
		original[item.ID] = item
		items[item.ID] = item
	}
	touched := map[string]bool{}
	now := time.Now().UTC()
	for index, change := range in.Changes {
		item, e := applyTodoChange(items, change, *r, now)
		if e != nil {
			return todoFailureDetails(e, fmt.Sprintf("/changes/%d", index)), todoCode(e), eIfInternal(e)
		}
		if touched[item.ID] {
			return nil, "invalid_tool_arguments", nil
		}
		touched[item.ID] = true
		items[item.ID] = item
	}
	if len(items) > maxTodos {
		return nil, "todo_limit", nil
	}
	proposed := make([]Todo, 0, len(items))
	for _, item := range items {
		proposed = append(proposed, item)
	}
	sort.Slice(proposed, func(i, j int) bool { return proposed[i].Position < proposed[j].Position })
	if e := validateTodos(tx, proposed, *r); e != nil {
		return todoFailureDetails(e, "/changes"), todoCode(e), eIfInternal(e)
	}
	changed := []Todo{}
	for _, item := range proposed {
		old, exists := original[item.ID]
		// Derived mutation metadata is assigned only after detecting a semantic change.
		if exists && reflect.DeepEqual(item, old) {
			continue
		}
		item.Version = old.Version + 1
		item.UpdatedRunID = r.ID
		item.LastStepID = &step.ID
		item.UpdatedAt = now
		if !exists {
			item.CreatedAt = now
		}
		changed = append(changed, item)
		items[item.ID] = item
	}
	if len(changed) == 0 {
		return list, "", nil
	}
	list.Items = []Todo{}
	for _, item := range proposed {
		list.Items = append(list.Items, items[item.ID])
	}
	list.Revision++
	list.EventRunID = &r.ID
	list.EventCursor = r.EventCursor + int64(len(changed))
	if len(raw(list)) > 32*1024 {
		return nil, "todo_limit", nil
	}
	// Free the previous active slot before starting another task in the same patch.
	sort.SliceStable(changed, func(i, j int) bool { return changed[i].Status != "in_progress" && changed[j].Status == "in_progress" })
	for _, item := range changed {
		if _, exists := original[item.ID]; !exists {
			e = tx.Create(&item).Error
		} else {
			e = tx.Save(&item).Error
		}
		if e != nil {
			return nil, "", e
		}
		previous := original[item.ID].Status
		kind := "todo_updated"
		if previous == "" {
			kind = "todo_created"
		}
		if e := appendTodoEvent(tx, r, kind, step, item, previous, in.Reason, list.Revision); e != nil {
			return nil, "", e
		}
	}
	r.TaskID = nil
	for _, item := range list.Items {
		if item.Status == "in_progress" {
			taskID := item.ID
			r.TaskID = &taskID
		}
	}
	if e := tx.Model(r).Update("task_id", r.TaskID).Error; e != nil {
		return nil, "", e
	}
	if e := saveTodoCursor(tx, &session, r, list.Revision); e != nil {
		return nil, "", e
	}
	list.EventRunID = &r.ID
	list.EventCursor = r.EventCursor
	return list, "", nil
}
func eIfInternal(e error) error {
	if todoCode(e) != "" {
		return nil
	}
	return e
}

func applyTodoChange(items map[string]Todo, c todoChange, r Run, now time.Time) (Todo, error) {
	item, exists := items[c.TaskID]
	if c.TaskID != "" && (!validID(c.TaskID) || !exists) {
		return item, todoFailure("todo_not_found")
	}
	if !exists {
		if c.Title == nil || c.Status != nil && *c.Status != "pending" && *c.Status != "in_progress" {
			return item, todoFieldFailure("invalid_tool_arguments", "/title",
				"新建任务必须提供标题，初始状态只能为 pending 或 in_progress")
		}
		item = Todo{ID: id(), SessionID: r.SessionID, Title: *c.Title, Status: "pending", Position: len(items), AgentID: r.AgentID, DependsOn: []string{}, CreatedRunID: r.ID}
	}
	oldStatus := item.Status
	if c.Title != nil {
		item.Title = strings.TrimSpace(*c.Title)
	}
	if !validTodoText(item.Title, 400) || utf8.RuneCountInString(item.Title) > 100 {
		return item, todoFieldFailure("invalid_tool_arguments", "/title", "标题不能为空，且不能超过 100 个字符")
	}
	if c.Position != nil {
		item.Position = *c.Position
	}
	if c.RequiresArtifact != nil {
		if exists && *c.RequiresArtifact != item.RequiresArtifact {
			return item, todoFieldFailure("invalid_tool_arguments", "/requiresArtifact", "草稿证据要求只能在新建任务时设置")
		}
		item.RequiresArtifact = *c.RequiresArtifact
	}
	if c.DependsOn != nil {
		item.DependsOn = append([]string{}, (*c.DependsOn)...)
	}
	if c.Summary != nil {
		item.Summary = strings.TrimSpace(*c.Summary)
	}
	if !utf8.ValidString(item.Summary) || len(item.Summary) > 1000 {
		return item, todoFieldFailure("invalid_tool_arguments", "/summary", "结果摘要不能超过 1000 个 UTF-8 字节")
	}
	if c.ArtifactID != nil {
		item.ArtifactID = nil
		if *c.ArtifactID != "" {
			if !validID(*c.ArtifactID) {
				return item, todoFailure("todo_artifact_invalid")
			}
			value := *c.ArtifactID
			item.ArtifactID = &value
		}
	}
	if c.Status != nil {
		item.Status = *c.Status
	}
	if err := transitionTodo(&item, oldStatus, r); err != nil {
		return item, err
	}
	if item.Status != oldStatus {
		if item.Status == "in_progress" {
			item.ActiveRunID = &r.ID
			item.StartedAt = &now
			item.FinishedAt = nil
			item.Attempt++
		} else {
			item.ActiveRunID = nil
			item.FinishedAt = &now
			if item.Status == "pending" {
				item.FinishedAt = nil
			}
		}
	}
	return item, nil
}

func validateTodos(tx *gorm.DB, items []Todo, r Run) error {
	byID := map[string]Todo{}
	active := 0
	for i, item := range items {
		if item.Position != i {
			return todoFailure("todo_position_invalid")
		}
		byID[item.ID] = item
		if item.Status == "in_progress" {
			active++
		}
	}
	if active > 1 {
		return todoFailure("todo_already_active")
	}
	for _, item := range items {
		seen := map[string]bool{}
		if len(item.DependsOn) > maxTodos-1 {
			return todoFailure("todo_dependency_invalid")
		}
		for _, dep := range item.DependsOn {
			parent, ok := byID[dep]
			if !ok || dep == item.ID || seen[dep] {
				return todoFailure("todo_dependency_invalid")
			}
			seen[dep] = true
			if (item.Status == "in_progress" || item.Status == "completed") && parent.Status != "completed" {
				return todoFailure("todo_dependency_incomplete")
			}
		}
		if item.Status == "completed" && item.RequiresArtifact && item.ArtifactID == nil {
			return todoFailure("todo_artifact_required")
		}
		if item.Status == "completed" {
			var pending int64
			if e := tx.Table("agent_media_requests m").Joins("JOIN agent_steps s ON s.id=m.step_id").Where(`s.task_id = ? AND s.created_at >= ? AND (m.status <> 'approved' OR NOT EXISTS (
			 SELECT 1 FROM image_tasks t WHERE t.id=m.generation_task_id AND t.status='succeeded'
			 AND (m.canvas_id IS NULL OR EXISTS (SELECT 1 FROM canvas_nodes n WHERE n.canvas_id=m.canvas_id AND n.id=m.canvas_node_id AND n.last_task_id=t.id
			 AND n.data->>'assetId' IN (SELECT id::text FROM image_assets WHERE task_id=t.id UNION ALL SELECT id::text FROM video_assets WHERE task_id=t.id)))
			))`, item.ID, item.StartedAt).Count(&pending).Error; e != nil {
				return e
			}
			if pending > 0 {
				return todoFailure("todo_dependency_incomplete")
			}
			if e := tx.Table("agent_canvas_operations o").Joins("JOIN agent_steps s ON s.id=o.step_id").Where("s.task_id=? AND s.created_at >= ? AND o.status <> 'applied'", item.ID, item.StartedAt).Count(&pending).Error; e != nil {
				return e
			}
			if pending > 0 {
				return todoFailure("todo_dependency_incomplete")
			}
		}
		if item.ArtifactID != nil {
			var count int64
			// A Todo references a committed session draft; the original save step keeps its provenance.
			e := tx.Model(&Artifact{}).Where("id = ? AND session_id = ?", *item.ArtifactID, r.SessionID).
				Count(&count).Error
			if e != nil {
				return e
			}
			if count == 0 {
				return todoFailure("todo_artifact_invalid")
			}
		}
	}
	colors := map[string]int{}
	var visit func(string) bool
	visit = func(id string) bool {
		if colors[id] == 1 {
			return false
		}
		if colors[id] == 2 {
			return true
		}
		colors[id] = 1
		for _, dep := range byID[id].DependsOn {
			if !visit(dep) {
				return false
			}
		}
		colors[id] = 2
		return true
	}
	for id := range byID {
		if !visit(id) {
			return todoFailure("todo_dependency_cycle")
		}
	}
	return nil
}
func saveTodoCursor(tx *gorm.DB, session *Session, r *Run, revision int64) error {
	return tx.Model(session).Updates(map[string]any{"todo_revision": revision, "todo_run_id": r.ID, "todo_event_cursor": r.EventCursor}).Error
}

// A run ending is not evidence of task completion. Preserve results and leave an
// explicit resumable state; queued tasks in the session remain untouched.
func settleTodos(tx *gorm.DB, r *Run) error {
	var session Session
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&session, "id = ?", r.SessionID).Error; e != nil {
		return e
	}
	var item Todo
	e := tx.Where("session_id = ? AND active_run_id = ? AND status = 'in_progress'", r.SessionID, r.ID).First(&item).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return nil
	}
	if e != nil {
		return e
	}
	previous := item.Status
	reason := r.ErrorCode
	item.Status = "blocked"
	if r.Status == "cancelled" {
		item.Status = "cancelled"
	}
	if r.Status == "failed" {
		item.Status = "failed"
	}
	if reason == "" {
		reason = "agent_run_ended_without_task_completion"
	}
	item.Summary = reason
	item.ActiveRunID = nil
	item.FinishedAt = r.FinishedAt
	item.Version++
	item.UpdatedRunID = r.ID
	item.UpdatedAt = time.Now().UTC()
	if e := tx.Save(&item).Error; e != nil {
		return e
	}
	if e := appendTodoEvent(tx, r, "todo_updated", nil, item, previous, reason, session.TodoRevision+1); e != nil {
		return e
	}
	r.TaskID = nil
	if e := tx.Model(r).Update("task_id", nil).Error; e != nil {
		return e
	}
	return saveTodoCursor(tx, &session, r, session.TodoRevision+1)
}

package agent

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Payload is an allowlist: public text/reasoning deltas only; no raw provider chunks, opaque signatures or credentials.
type EventPayload struct {
	TextDelta          string `json:"textDelta,omitempty"`
	Todo               *Todo  `json:"todo,omitempty"`
	TodoRevision       int64  `json:"todoRevision,omitempty"`
	PreviousTodoStatus string `json:"previousTodoStatus,omitempty"`
	Reason             string `json:"reason,omitempty"`
	Status             string `json:"status"`
	Phase              string `json:"phase"`
	ErrorCode          string `json:"errorCode"`
	RecoveryAction     string `json:"recoveryAction"`
	Outcome            string `json:"outcome,omitempty"`
	Name               string `json:"name,omitempty"`
	MaxAttempts        int    `json:"maxAttempts"`
}
type Event struct {
	SessionSequence int64        `json:"sessionSequence"`
	RunID           string       `json:"runId" gorm:"primaryKey"`
	Sequence        int64        `json:"sequence" gorm:"primaryKey;autoIncrement:false"`
	SessionID       string       `json:"sessionId"`
	RootRunID       string       `json:"rootRunId"`
	ParentRunID     *string      `json:"parentRunId"`
	AgentID         string       `json:"agentId"`
	TaskID          *string      `json:"taskId"`
	StepID          *int64       `json:"stepId"`
	Attempt         int          `json:"attempt"`
	Type            string       `json:"type"`
	Payload         EventPayload `json:"payload" gorm:"serializer:json;type:jsonb"`
	OccurredAt      time.Time    `json:"occurredAt"`
}

func (Event) TableName() string { return "agent_events" }

type EventPage struct {
	Events       []Event `json:"events"`
	NextCursor   int64   `json:"nextCursor"`
	LatestCursor int64   `json:"latestCursor"`
	HasMore      bool    `json:"hasMore"`
	RunStatus    string  `json:"-"`
}

// All callers hold the run UPDATE lock (or just inserted it), in the same transaction
// as the represented state/side effect. Per-run sequence cannot overtake a commit.
func appendEvent(tx *gorm.DB, r *Run, kind string, step *Step) error {
	return appendExecutionEvent(tx, r, kind, step, nil, "", "", 0, "")
}
func appendTodoEvent(tx *gorm.DB, r *Run, kind string, step *Step, item Todo, previous, reason string, revision int64) error {
	return appendExecutionEvent(tx, r, kind, step, &item, previous, reason, revision, "")
}

type sessionEventCursor struct {
	SessionID string `gorm:"primaryKey"`
	Sequence  int64
}

func (sessionEventCursor) TableName() string { return "agent_session_event_cursors" }
func appendExecutionEvent(tx *gorm.DB, r *Run, kind string, step *Step, todo *Todo, previous, reason string, revision int64, delta string) error {
	eventSession := r.SessionID
	if r.ParentRunID != nil {
		var root Run
		if err := tx.Select("session_id").First(&root, "id=? AND user_id=?", r.RootRunID, r.UserID).Error; err != nil {
			return err
		}
		eventSession = root.SessionID
	}
	cursor := sessionEventCursor{SessionID: eventSession}
	if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&cursor).Error; e != nil {
		return e
	}
	if e := tx.Model(&cursor).UpdateColumn("sequence", gorm.Expr("sequence + 1")).Error; e != nil {
		return e
	}
	if e := tx.First(&cursor, "session_id = ?", eventSession).Error; e != nil {
		return e
	}
	r.EventCursor++
	event := Event{SessionSequence: cursor.Sequence,
		RunID:     r.ID,
		Sequence:  r.EventCursor,
		SessionID: eventSession,
		RootRunID: r.RootRunID,

		ParentRunID: r.ParentRunID, AgentID: r.AgentID, TaskID: r.TaskID, Attempt: r.WorkerAttempt,
		Type: kind, OccurredAt: time.Now().UTC(), Payload: EventPayload{Status: r.Status, Phase: r.Phase,
			ErrorCode: r.ErrorCode, RecoveryAction: r.RecoveryAction, MaxAttempts: r.WorkerMaxAttempts}}
	event.Payload.TextDelta = delta
	if step != nil {
		event.StepID = &step.ID
		event.Attempt = step.Attempt
		event.Payload.MaxAttempts = step.MaxAttempts
		event.Payload.Outcome, event.Payload.ErrorCode, event.Payload.Name = step.Outcome, step.ErrorCode, step.Name
		event.TaskID = step.TaskID
	}
	if todo != nil {
		event.TaskID = &todo.ID
		event.Payload.Todo = todo
		event.Payload.TodoRevision = revision
		event.Payload.PreviousTodoStatus = previous
		event.Payload.Reason = reason
	}
	if e := tx.Create(&event).Error; e != nil {
		return e
	}
	if e := tx.Model(r).Update("event_cursor", r.EventCursor).Error; e != nil {
		return e
	}
	if r.ExecutionSource == "connector" && r.ParentRunID == nil {
		return tx.Exec("SELECT pg_notify(?, ?)", externalRunChannel, r.ID).Error
	}
	return nil
}

func (s *Service) recordPreview(ctx context.Context, rid string, step *Step, delta string) error {
	if len(step.PreviewText)+len(delta) > 65536 {
		return errors.New("agent_output_limit")
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		r, e := lockRun(tx, rid)
		if e != nil {
			return e
		}
		step.PreviewText += delta
		if e := tx.Model(step).Update("preview_text", step.PreviewText).Error; e != nil {
			return e
		}
		return appendExecutionEvent(tx, &r, "message_delta", step, nil, "", "", 0, delta)
	})
}

func (s *Service) SessionEvents(ctx context.Context, user, sid string, after int64, limit int) (EventPage, error) {
	page := EventPage{Events: []Event{}, NextCursor: after}
	if !validID(sid) || after < 0 || limit < 1 || limit > 100 {
		return page, ErrInvalid
	}
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := userActive(tx, user); e != nil {
			return e
		}
		var session Session
		if e := tx.First(&session, "id = ? AND user_id = ?", sid, user).Error; e != nil {
			return lookup(e)
		}
		var cursor sessionEventCursor
		e := tx.First(&cursor, "session_id = ?", sid).Error
		if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		page.LatestCursor = cursor.Sequence
		if after > cursor.Sequence {
			return ErrConflict
		}
		if e := tx.Where("session_id = ? AND session_sequence > ? AND session_sequence <= ?", sid, after, cursor.Sequence).Order("session_sequence").Limit(limit).Find(&page.Events).Error; e != nil {
			return e
		}
		if len(page.Events) > 0 {
			page.NextCursor = page.Events[len(page.Events)-1].SessionSequence
		}
		page.HasMore = page.NextCursor < page.LatestCursor
		return nil
	})
	return page, e
}

func (s *Service) Events(ctx context.Context, user, rid string, after int64, limit int) (EventPage, error) {
	page := EventPage{Events: []Event{}, NextCursor: after}
	if !validID(rid) {
		return page, ErrNotFound
	}
	if after < 0 || limit < 1 || limit > 100 {
		return page, ErrInvalid
	}
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := userActive(tx, user); e != nil {
			return e
		}
		var r Run
		if e := tx.Clauses(clause.Locking{Strength: "SHARE"}).First(&r, "id = ? AND user_id = ?", rid, user).Error; e != nil {
			return lookup(e)
		}
		if after > r.EventCursor {
			return ErrConflict
		}
		page.LatestCursor = r.EventCursor
		page.RunStatus = r.Status
		if e := tx.Where("run_id = ? AND sequence > ? AND sequence <= ?", rid, after, r.EventCursor).Order("sequence").Limit(limit).Find(&page.Events).Error; e != nil {
			return e
		}
		if len(page.Events) > 0 {
			page.NextCursor = page.Events[len(page.Events)-1].Sequence
		}
		page.HasMore = page.NextCursor < page.LatestCursor
		return nil
	})
	return page, e
}

func (s *Service) observePhase(ctx context.Context, rid, phase string, step *Step) error {
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		r, e := lockRun(tx, rid)
		if e != nil {
			return e
		}
		if r.Phase == phase {
			return nil
		}
		r.Phase = phase
		if e := tx.Model(&r).Update("phase", phase).Error; e != nil {
			return e
		}
		return appendEvent(tx, &r, "phase_changed", step)
	})
}

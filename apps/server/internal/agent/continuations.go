package agent

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"openmera.local/server/internal/scope"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var errPaused = errors.New("agent_paused")

type generationKey struct{}

const maxQuestionOptions = 12

type QuestionOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}
type Question struct {
	ID          string           `json:"id"`
	Title       string           `json:"title"`
	Options     []QuestionOption `json:"options"`
	Multiple    bool             `json:"multiple"`
	AllowCustom bool             `json:"allowCustom"`
}
type Answer struct {
	QuestionID string   `json:"questionId"`
	OptionIDs  []string `json:"optionIds"`
	Text       string   `json:"text"`
}
type Interaction struct {
	Kind              string        `json:"kind" gorm:"default:question"`
	Subject           ReviewSubject `json:"subject" gorm:"serializer:json;type:jsonb"`
	ID                string        `json:"id" gorm:"primaryKey"`
	RunID             string        `json:"runId"`
	SessionID         string        `json:"sessionId"`
	UserID            string        `json:"-"`
	StepID            int64         `json:"stepId"`
	Questions         []Question    `json:"questions" gorm:"serializer:json;type:jsonb"`
	Answers           []Answer      `json:"answers" gorm:"serializer:json;type:jsonb"`
	Status            string        `json:"status"`
	Revision          int64         `json:"revision"`
	ResponseRequestID *string       `json:"-"`
	ResponseHash      string        `json:"-"`
	CreatedAt         time.Time     `json:"createdAt"`
	ExpiresAt         time.Time     `json:"expiresAt"`
	RespondedAt       *time.Time    `json:"respondedAt"`
}

func (Interaction) TableName() string { return "agent_interactions" }

type InteractionResponse struct {
	RequestID        string   `json:"requestId"`
	ExpectedRevision int64    `json:"expectedRevision"`
	Answers          []Answer `json:"answers"`
}

func questionIDSchema() map[string]any {
	return map[string]any{"type": "string", "minLength": 1, "maxLength": 64, "pattern": "^[a-zA-Z0-9_-]+$"}
}

func continuationDefinitions() []toolDefinition {
	return []toolDefinition{
		{
			"request_user_input", "询问必要信息",
			"Ask 1-3 necessary questions and durably pause until the user answers. " +
				"Use only when missing information materially changes the result. " +
				"Existing authorization is not a reason to ask again. Each question has a stable id and title, " +
				"0-12 options with id/label, multiple, and allowCustom. No selected option is submitted automatically.",
			object(map[string]any{
				"questions": map[string]any{
					"type": "array", "minItems": 1, "maxItems": 3,
					"items": object(map[string]any{
						"id":    questionIDSchema(),
						"title": map[string]any{"type": "string", "minLength": 1, "maxLength": 300},
						"options": map[string]any{
							"type": "array", "maxItems": maxQuestionOptions,
							"items": object(map[string]any{
								"id":    questionIDSchema(),
								"label": map[string]any{"type": "string", "minLength": 1, "maxLength": 200},
							}, "id", "label"),
						},
						"multiple":    map[string]any{"type": "boolean"},
						"allowCustom": map[string]any{"type": "boolean"},
					}, "id", "title", "options", "multiple", "allowCustom"),
				},
			}, "questions"),
		},
		{"wait_for_media", "等待生成结果", "Wait durably for the media requests created in THIS run, including manual approval, generation and archival. Call this once after preparing all requested outputs, before claiming completion or arranging final results. The server releases the worker while waiting. Never poll get_media_result in a loop, and never recreate pending or uncertain requests.", object(map[string]any{"requestIds": map[string]any{"type": "array", "minItems": 1, "maxItems": 32, "uniqueItems": true, "items": map[string]any{"type": "string", "format": "uuid"}}}, "requestIds")},
	}
}

func (s *Service) queueContinuation(tx *gorm.DB, r *Run, poll bool) error {
	sqlTx, ok := tx.Statement.ConnPool.(*sql.Tx)
	if !ok || s.Queue == nil {
		return ErrUnavailable
	}
	_, e := s.Queue.InsertTx(tx.Statement.Context, sqlTx, Args{RunID: r.ID, Generation: r.ExecutionGeneration, Poll: poll}, &river.InsertOpts{Queue: "agents", MaxAttempts: r.WorkerMaxAttempts, UniqueOpts: river.UniqueOpts{ByArgs: true}})
	return e
}
func accountSegment(r *Run) {
	if r.SegmentStartedAt != nil {
		r.ExecutionMilliseconds += max(0, time.Since(*r.SegmentStartedAt).Milliseconds())
		r.SegmentStartedAt = nil
	}
}
func (s *Service) pauseRun(tx *gorm.DB, r *Run, status, kind string, stepID int64, ids []string) error {
	accountSegment(r)
	until := time.Now().UTC().Add(24 * time.Hour)
	r.Status, r.WaitKind, r.WaitStepID, r.WaitIDs, r.WaitExpiresAt = status, kind, &stepID, ids, &until
	if ids == nil {
		r.WaitIDs = []string{}
	}
	if e := tx.Model(r).Updates(map[string]any{"status": status, "wait_kind": kind, "wait_step_id": stepID, "wait_ids": raw(r.WaitIDs), "wait_expires_at": until, "execution_milliseconds": r.ExecutionMilliseconds, "segment_started_at": nil}).Error; e != nil {
		return e
	}
	if e := appendEvent(tx, r, "run_paused", nil); e != nil {
		return e
	}
	return s.queueContinuation(tx, r, true)
}
func (s *Service) resumeRun(tx *gorm.DB, r *Run) error {
	if !waiting(*r) || r.StopRequested {
		return ErrConflict
	}
	r.ExecutionGeneration++
	r.Status, r.Phase = "queued", "queued"
	if e := tx.Model(r).Updates(map[string]any{"status": r.Status, "phase": r.Phase, "execution_generation": r.ExecutionGeneration, "wait_expires_at": nil}).Error; e != nil {
		return e
	}
	if e := appendEvent(tx, r, "run_resumed", nil); e != nil {
		return e
	}
	return s.queueContinuation(tx, r, false)
}
func (s *Service) pollContinuation(ctx context.Context, args Args) error {
	wait := time.Second
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var r Run
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&r, "id = ?", args.RunID).Error; e != nil {
			return e
		}
		if r.ExecutionGeneration != args.Generation || !waiting(r) {
			wait = 0
			return nil
		}
		if e := userActive(tx, r.UserID); e != nil {
			wait = 0
			return s.finishTx(tx, &r, "agent_account_disabled")
		}
		if r.WaitExpiresAt != nil && time.Now().After(*r.WaitExpiresAt) {
			wait = 0
			if e := tx.Model(&Interaction{}).Where("run_id = ? AND status = 'pending'", r.ID).Updates(map[string]any{"status": "expired", "revision": gorm.Expr("revision + 1")}).Error; e != nil {
				return e
			}
			return s.finishTx(tx, &r, "agent_wait_expired")
		}
		if e := s.reconcileExternalTx(tx, &r); e != nil {
			return e
		}
		if !waiting(r) {
			wait = 0
			return nil
		}
		ready, interval, err := s.continuationReady(tx, &r)
		if err != nil {
			return err
		}
		wait = interval
		if !ready {
			return nil
		}
		wait = 0
		if r.WaitKind == "finalize" {
			return s.finishTx(tx, &r, "")
		}
		return s.resumeRun(tx, &r)
	})
	if e != nil {
		return e
	}
	if wait > 0 {
		return river.JobSnooze(wait)
	}
	return nil
}

func validQuestionID(v string) bool {
	if len(v) < 1 || len(v) > 64 {
		return false
	}
	for _, c := range v {
		if c != '-' && c != '_' && (c < 'a' || c > 'z') && (c < 'A' || c > 'Z') && (c < '0' || c > '9') {
			return false
		}
	}
	return true
}
func validateQuestions(questions []Question) bool {
	if len(questions) < 1 || len(questions) > 3 {
		return false
	}
	seen := map[string]bool{}
	for _, q := range questions {
		if !validQuestionID(q.ID) || seen[q.ID] || strings.TrimSpace(q.Title) == "" ||
			len([]rune(q.Title)) > 300 || len(q.Options) > maxQuestionOptions ||
			len(q.Options) == 0 && !q.AllowCustom {
			return false
		}
		seen[q.ID] = true
		options := map[string]bool{}
		for _, o := range q.Options {
			if !validQuestionID(o.ID) || options[o.ID] || strings.TrimSpace(o.Label) == "" || len([]rune(o.Label)) > 200 {
				return false
			}
			options[o.ID] = true
		}
	}
	return true
}
func validateAnswers(questions []Question, answers []Answer) bool {
	if len(questions) != len(answers) {
		return false
	}
	seen := map[string]bool{}
	for _, a := range answers {
		var q *Question
		for i := range questions {
			if questions[i].ID == a.QuestionID {
				q = &questions[i]
			}
		}
		if q == nil || seen[a.QuestionID] || len([]rune(a.Text)) > 4000 || (!q.AllowCustom && a.Text != "") || (!q.Multiple && len(a.OptionIDs) > 1) || len(a.OptionIDs) == 0 && strings.TrimSpace(a.Text) == "" {
			return false
		}
		seen[a.QuestionID] = true
		selected := map[string]bool{}
		for _, option := range a.OptionIDs {
			found := false
			for _, o := range q.Options {
				if o.ID == option {
					found = true
				}
			}
			if !found || selected[option] {
				return false
			}
			selected[option] = true
		}
	}
	return true
}
func (s *Service) AnswerInteraction(ctx context.Context, user, iid string, in InteractionResponse) (Interaction, error) {
	var item Interaction
	if !validID(iid) || !validID(in.RequestID) || in.ExpectedRevision < 1 {
		return item, ErrInvalid
	}
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := userActive(tx, user); e != nil {
			return e
		}
		if e := tx.First(&item, "id = ? AND user_id = ?", iid, user).Error; e != nil {
			return lookup(e)
		}
		var r Run
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&r, "id = ? AND user_id = ?", item.RunID, user).Error; e != nil {
			return lookup(e)
		}
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&item, "id = ?", iid).Error; e != nil {
			return e
		}
		if item.ResponseRequestID != nil && *item.ResponseRequestID == in.RequestID {
			if item.ResponseHash != hash(in) {
				return ErrConflict
			}
			return nil
		}
		if item.Status != "pending" || item.Revision != in.ExpectedRevision || r.Status != "waiting_input" || r.StopRequested || time.Now().After(item.ExpiresAt) {
			return ErrConflict
		}
		if !validateAnswers(item.Questions, in.Answers) {
			return ErrInvalid
		}
		return s.applyInteractionAnswer(tx, &r, &item, in)

	})
	return item, e
}
func (s *Service) mediaWaitState(tx *gorm.DB, r Run, ids []string) ([]MediaRequest, string, error) {
	rows := []MediaRequest{}
	if len(ids) < 1 || len(ids) > 32 {
		return rows, "", ErrInvalid
	}
	if e := tx.Where("id IN ? AND run_id = ? AND user_id = ?", ids, r.ID, r.UserID).Order("created_at,id").Find(&rows).Error; e != nil {
		return nil, "", e
	}
	if len(rows) != len(ids) {
		return nil, "", ErrInvalid
	}
	state := "ready"
	for i := range rows {
		req := &rows[i]
		if req.Status == "pending" {
			if req.PermissionMode == "manual" {
				state = "waiting_approval"
			} else if state != "waiting_approval" {
				state = "waiting_external"
			}
			continue
		}
		if req.GenerationTaskID != nil {
			if s.Media == nil {
				return nil, "", ErrUnavailable
			}
			task, e := s.Media.Get(tx.Statement.Context, r.UserID, *req.GenerationTaskID)
			if e != nil {
				return nil, "", e
			}
			req.Generation = &task
			if e := canvasResultState(tx, req); e != nil {
				return nil, "", e
			}
			if req.CanvasResultState == "waiting" && state != "waiting_approval" {
				state = "waiting_external"
			}
			if task.Status != "succeeded" && task.Status != "failed" && task.Status != "uncertain" && task.Status != "cancelled" && state != "waiting_approval" {
				state = "waiting_external"
			}
		}
	}
	return rows, state, nil
}

// Generation archival and the canvas owner's save are separate receipts. Never
// make the worker write node data, or recreate a node removed during generation.
func canvasResultState(tx *gorm.DB, req *MediaRequest) error {
	if req.CanvasID == nil || req.CanvasNodeID == nil || req.Generation == nil || req.Generation.Status != "succeeded" || req.Generation.Result == nil {
		return nil
	}
	var saved bool
	err := tx.Raw(`SELECT EXISTS (SELECT 1 FROM agent_canvas_result_receipts
	WHERE canvas_id=? AND node_id=? AND task_id=? AND asset_id=?
	AND EXISTS (SELECT 1 FROM agent_runs WHERE id=? AND finished_at IS NOT NULL))`,
		*req.CanvasID, *req.CanvasNodeID, req.Generation.ID, req.Generation.Result.ID, req.RunID).Scan(&saved).Error
	if err != nil {
		return err
	}
	if saved {
		req.CanvasResultState = "saved"
		return nil
	}
	var row struct {
		LastTaskID *string
		AssetID    string
	}
	q := tx.Table("canvas_nodes n").Select("n.last_task_id, n.data->>'assetId' AS asset_id").Joins("JOIN canvases c ON c.id = n.canvas_id").Where("n.canvas_id = ? AND n.id = ? AND c.owner_id = ? AND c.scope_id=?", *req.CanvasID, *req.CanvasNodeID, req.UserID, scope.PersonalID(req.UserID)).Take(&row)
	if errors.Is(q.Error, gorm.ErrRecordNotFound) {
		req.CanvasResultState = "deleted"
		return nil
	}
	if q.Error != nil {
		return q.Error
	}
	req.CanvasResultState = "waiting"
	if row.LastTaskID == nil || *row.LastTaskID != req.Generation.ID {
		req.CanvasResultState = "superseded"
	} else if row.AssetID == req.Generation.Result.ID {
		req.CanvasResultState = "saved"
	}
	return nil
}

func (s *Service) continuationTool(tx *gorm.DB, r *Run, step *Step, name string, args json.RawMessage) (any, string, error) {
	if name == "request_user_input" {
		var in struct {
			Questions []Question `json:"questions"`
		}
		if decodeArgs(args, &in) != nil || !validateQuestions(in.Questions) {
			return nil, "invalid_tool_arguments", nil
		}
		item := Interaction{ID: id(), RunID: r.ID, SessionID: r.SessionID, UserID: r.UserID, StepID: step.ID, Questions: in.Questions, Answers: []Answer{}, Status: "pending", Revision: 1, ExpiresAt: time.Now().UTC().Add(24 * time.Hour)}
		if e := tx.Create(&item).Error; e != nil {
			return nil, "", e
		}
		if e := appendEvent(tx, r, "interaction_requested", step); e != nil {
			return nil, "", e
		}
		if e := s.pauseRun(tx, r, "waiting_input", "question", step.ID, nil); e != nil {
			return nil, "", e
		}
		return nil, "", errPaused
	}
	var in struct {
		RequestIDs []string `json:"requestIds"`
	}
	if decodeArgs(args, &in) != nil {
		return nil, "invalid_tool_arguments", nil
	}
	rows, status, e := s.mediaWaitState(tx, *r, in.RequestIDs)
	if e != nil {
		if errors.Is(e, ErrInvalid) {
			return nil, "invalid_tool_arguments", nil
		}
		return nil, "", e
	}
	if status != "ready" {
		if e := s.pauseRun(tx, r, status, "media", step.ID, in.RequestIDs); e != nil {
			return nil, "", e
		}
		return nil, "", errPaused
	}
	return map[string]any{"requests": rows, "complete": true}, "", nil
}

func (s *Service) applyInteractionAnswer(tx *gorm.DB, r *Run, item *Interaction, in InteractionResponse) error {
	if err := s.validateReviewAnswer(tx, *r, *item); err != nil {
		return err
	}
	if err := s.applyPackagingStyleAnswer(tx, r, in.Answers); err != nil {
		return err
	}
	now := time.Now().UTC()
	item.Status = "answered"
	item.Answers = in.Answers
	item.Revision++
	item.RespondedAt = &now
	item.ResponseRequestID = &in.RequestID
	item.ResponseHash = hash(in)
	if e := tx.Save(item).Error; e != nil {
		return e
	}
	var step Step
	if e := tx.First(&step, item.StepID).Error; e != nil {
		return e
	}
	result := raw(map[string]any{"content": []any{map[string]any{"type": "text", "text": string(raw(map[string]any{"answers": in.Answers}))}}, "details": map[string]any{"answers": in.Answers}, "isError": false})
	if _, e := s.completeTool(tx, r, &step, step.Name, "", result); e != nil {
		return e
	}
	if e := appendEvent(tx, r, "interaction_answered", &step); e != nil {
		return e
	}
	if reviewStopped(*item) {
		r.StopRequested = true
		if err := tx.Model(r).Update("stop_requested", true).Error; err != nil {
			return err
		}
		return s.finishTx(tx, r, "agent_stopped")
	}
	return s.resumeRun(tx, r)
}

func (s *Service) continuationReady(tx *gorm.DB, r *Run) (bool, time.Duration, error) {
	ready := false
	switch r.WaitKind {
	case "question", "review", "studio_scene":
		return false, 30 * time.Second, nil
	case "delegation":
		var err error
		ready, err = delegationReady(tx, *r)
		if err != nil {
			return false, 0, err
		}
	case "canvas":
		var op CanvasOperation
		if e := tx.First(&op, "step_id = ?", r.WaitStepID).Error; e != nil {
			return false, 0, e
		}
		ready = op.Status != "pending"
	case "media", "finalize":
		_, status, e := s.mediaWaitState(tx, *r, r.WaitIDs)
		if e != nil {
			return false, 0, e
		}
		ready = status == "ready"
		if !ready && status != r.Status {
			r.Status = status
			if e := tx.Model(r).Update("status", status).Error; e != nil {
				return false, 0, e
			}
			if e := appendEvent(tx, r, "run_paused", nil); e != nil {
				return false, 0, e
			}
		}
	}
	return ready, time.Second, nil
}

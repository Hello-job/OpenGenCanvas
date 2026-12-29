package agent

import (
	"context"
	"database/sql"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/credits"
)

// Diagnostics projects one authorized task tree at a single database snapshot.
// Do not include message bodies, tool arguments/results, event payloads or upstream URLs.
func (s *Service) Diagnostics(ctx context.Context, user, id string) (RunDiagnostics, error) {
	report := RunDiagnostics{RunID: id, CapturedAt: time.Now().UTC(), Runs: []DiagnosticRun{}}
	if !validID(id) {
		return report, ErrNotFound
	}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var root Run
		if err := tx.First(&root, "id=? AND user_id=? AND parent_run_id IS NULL", id, user).Error; err != nil {
			return lookup(err)
		}
		report.RootRunID = runBudgetID(root)
		runs := []Run{root}
		var children []Run
		if err := tx.Where("user_id=? AND root_run_id=? AND id<>?", user, id, id).
			Order("created_at,id").Find(&children).Error; err != nil {
			return err
		}
		for _, r := range append(runs, children...) {
			entry, err := s.diagnoseRun(tx, r, report.CapturedAt)
			if err != nil {
				return err
			}
			report.Runs = append(report.Runs, entry)
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	return report, err
}

func (s *Service) diagnoseRun(tx *gorm.DB, r Run, now time.Time) (DiagnosticRun, error) {
	out := DiagnosticRun{RunID: r.ID, ParentRunID: r.ParentRunID, AgentID: r.AgentID, ModelRevision: r.ModelRevision,
		SkillRevision: r.SkillRevision, Status: r.Status, Phase: r.Phase, ErrorCode: r.ErrorCode,
		WorkerAttempt: r.WorkerAttempt, Generation: r.ExecutionGeneration, EventCursor: r.EventCursor,
		ExecutionMilliseconds: r.ExecutionMilliseconds, Steps: []DiagnosticStep{}, Events: []DiagnosticEvent{},
		Media: []DiagnosticMedia{}, ArtifactIDs: []string{}, PublicationIDs: []string{}}
	// Older or unreadable snapshots can still be diagnosed from durable receipts.
	var revision struct {
		RuntimeRevision string `json:"runtimeRevision"`
	}
	if s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &revision) == nil {
		out.RuntimeRevision = revision.RuntimeRevision
	}
	if r.SegmentStartedAt != nil {
		out.ExecutionMilliseconds += max(0, now.Sub(*r.SegmentStartedAt).Milliseconds())
	}
	if waiting(r) {
		out.WaitingReason = r.WaitKind
		out.CurrentStepID = r.WaitStepID
	}
	var steps []Step
	if err := tx.Select("id, run_id, kind, name, status, outcome, error_code, started_at, finished_at, usage").
		Where("run_id=?", r.ID).Order("id").Find(&steps).Error; err != nil {
		return out, err
	}
	if err := projectRunBilling(tx, &r, steps); err != nil {
		return out, err
	}
	out.Billing = r.Billing
	out.addSteps(r, steps)
	if err := tx.Model(&Event{}).Select("sequence,step_id,type,occurred_at").Where("run_id=? AND type NOT IN ?", r.ID,
		[]string{"message_delta", "reasoning_delta"}).Order("sequence").Scan(&out.Events).Error; err != nil {
		return out, err
	}
	if waiting(r) {
		for _, event := range out.Events {
			if event.Type == "run_paused" {
				started := event.OccurredAt
				out.WaitingSince = &started
			}
		}
	}
	if err := tx.Model(&Artifact{}).Where("run_id=? AND session_id=?", r.ID, r.SessionID).
		Order("created_at,id").Pluck("id", &out.ArtifactIDs).Error; err != nil {
		return out, err
	}
	if err := tx.Model(&CodePublication{}).Where("run_id=?", r.ID).
		Order("created_at,id").Pluck("id", &out.PublicationIDs).Error; err != nil {
		return out, err
	}
	var reqs []MediaRequest
	if err := tx.Where("user_id=? AND run_id=?", r.UserID, r.ID).Order("created_at,id").Find(&reqs).Error; err != nil {
		return out, err
	}
	for _, req := range reqs {
		m, err := s.diagnoseMedia(tx, req)
		if err != nil {
			return out, err
		}
		out.Media = append(out.Media, m)
		if out.FailureStepID == nil && r.Status == "uncertain" && m.GenerationStatus == "uncertain" {
			out.FailureStepID = &m.StepID
		}
	}
	out.FailureClass = failureClass(r.ErrorCode)
	out.NextAction = diagnosticAction(r, out.Media)
	return out, nil
}

func (out *DiagnosticRun) addSteps(r Run, steps []Step) {
	for _, step := range steps {
		switch step.Kind {
		case "model":
			out.ModelSteps++
		case "tool":
			out.ToolSteps++
		}
		out.Steps = append(out.Steps, DiagnosticStep{ID: step.ID, Kind: step.Kind, Name: step.Name, Status: step.Status,
			Outcome: step.Outcome, ErrorCode: step.ErrorCode, FailureClass: failureClass(step.ErrorCode),
			StartedAt: step.StartedAt, FinishedAt: step.FinishedAt,
			Usage: credits.SanitizeUsage(step.Usage), Billing: step.Billing})
		if step.ErrorCode != "" && (step.ErrorCode == r.ErrorCode ||
			(r.ErrorCode == "agent_no_progress" && step.ErrorCode == "invalid_tool_arguments")) {
			id := step.ID
			out.FailureStepID = &id
		}
		if r.Status == "running" && step.Outcome == "pending" {
			id := step.ID
			out.CurrentStepID = &id
		}
	}
}

func (s *Service) diagnoseMedia(tx *gorm.DB, req MediaRequest) (DiagnosticMedia, error) {
	m := DiagnosticMedia{ID: req.ID, StepID: req.StepID, Kind: req.Kind,
		ModelRevision: req.ModelRevision, Status: req.Status,
		CanvasID: req.CanvasID, CanvasNodeID: req.CanvasNodeID, InputAssetIDs: append([]string{}, req.InputAssetIDs...),
		GenerationTaskID: req.GenerationTaskID, OutputAssetIDs: []string{}}
	if req.GenerationTaskID == nil {
		return m, nil
	}
	if s.Media == nil {
		return m, ErrUnavailable
	}
	task, err := s.Media.GetTx(tx, req.UserID, *req.GenerationTaskID)
	if err != nil {
		return m, err
	}
	req.Generation = &task
	if err := canvasResultState(tx, &req); err != nil {
		return m, err
	}
	m.CanvasResultState, m.GenerationStatus = req.CanvasResultState, task.Status
	m.ErrorCode, m.Billing = task.ErrorCode, task.Billing
	m.InputAssetIDs = append([]string{}, task.InputAssetIDs...)
	for _, output := range task.Outputs {
		m.OutputAssetIDs = append(m.OutputAssetIDs, output.Asset.ID)
	}
	if task.Result != nil {
		m.DurationMS = task.Result.DurationMS
		if len(m.OutputAssetIDs) == 0 {
			m.OutputAssetIDs = append(m.OutputAssetIDs, task.Result.ID)
		}
	}
	return m, nil
}

func diagnosticAction(r Run, media []DiagnosticMedia) string {
	if r.Status == "uncertain" || r.RecoveryAction == "check_result" {
		return "check_result"
	}
	for _, m := range media {
		if m.GenerationStatus == "uncertain" {
			return "check_result"
		}
	}
	switch r.Status {
	case "waiting_input":
		return "answer_question"
	case "waiting_approval":
		return "review_request"
	case "waiting_external":
		for _, m := range media {
			if m.CanvasResultState == "waiting" {
				return "save_canvas"
			}
		}
		return "await_" + r.WaitKind
	case "queued", "running":
		return "await_worker"
	default:
		return r.RecoveryAction
	}
}

func failureClass(code string) string {
	switch {
	case code == "":
		return ""
	case strings.Contains(code, "uncertain") || strings.Contains(code, "unconfirmed") ||
		code == "agent_upstream_unknown":
		return "unknown_outcome"
	case code == "agent_no_progress":
		return "no_progress"
	case code == "invalid_tool_arguments" || strings.HasPrefix(code, "invalid_reference"):
		return "invalid_arguments"
	case strings.Contains(code, "acceptance") || strings.Contains(code, "repair_limit"):
		return "acceptance"
	case strings.Contains(code, "unsaved") || strings.Contains(code, "canvas_conflict"):
		return "canvas_save"
	case strings.Contains(code, "not_allowed") || strings.Contains(code, "unauthorized") ||
		code == "agent_account_disabled" || code == "agent_canvas_scope_changed":
		return "permission"
	case strings.HasPrefix(code, "agent_upstream"):
		return "upstream"
	case strings.HasSuffix(code, "_limit") || strings.HasPrefix(code, "credit_"):
		return "budget"
	case strings.HasSuffix(code, "_timeout") || strings.HasSuffix(code, "_interrupted") ||
		strings.HasSuffix(code, "_unavailable"):
		return "infrastructure"
	default:
		return "unclassified"
	}
}

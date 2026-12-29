package agent

import (
	"encoding/json"
	"errors"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/scope"
)

// River is redelivering the original job. Never start a new process under the old
// generation. The new generation and its queue entry commit together.
func (s *Service) recoverWorker(tx *gorm.DB, r *Run) error {
	if err := appendEvent(tx, r, "worker_recovered", nil); err != nil {
		return err
	}
	if r.StopRequested {
		return s.finishTx(tx, r, "agent_stopped")
	}
	if err := userActive(tx, r.UserID); err != nil {
		if errors.Is(err, ErrNotFound) {
			return s.finishTx(tx, r, "agent_account_disabled")
		}
		return err
	}
	var snap snapshot
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
		return s.finishTx(tx, r, "agent_snapshot_unavailable")
	}
	rev := runtimeFamily(snap.RuntimeRevision)
	if (rev != runtimeRevision && rev != imageCrewRuntime) || r.StartedAt == nil ||
		r.SegmentStartedAt == nil ||
		snap.Memory != nil || len(snap.Plugins) > 0 ||
		snap.Director != nil || snap.Studio != nil || snap.Script != nil ||
		snap.ToolFreePrompt != "" || r.ParentRunID != nil || r.ExecutionSource == "connector" {
		return s.finishTx(tx, r, "agent_worker_interrupted")
	}
	if cid := runCanvasID(*r); cid != "" {
		if err := canvas.New(tx).PersonalContext(tx, r.UserID, cid); err != nil {
			if errors.Is(err, canvas.ErrNotFound) || errors.Is(err, scope.ErrNotFound) ||
				errors.Is(err, scope.ErrForbidden) || errors.Is(err, scope.ErrFeatureUnavailable) {
				return s.finishTx(tx, r, "agent_canvas_scope_changed")
			}
			return err
		}
	}
	action, err := checkpointRecovery(tx, *r)
	if err != nil {
		return err
	}
	switch action {
	case "check_result":
		return s.finishTx(tx, r, "agent_result_uncertain")
	case "new_run":
		return s.finishTx(tx, r, "agent_worker_interrupted")
	case "finish":
		return s.finishTx(tx, r, "")
	}
	var resumed int64
	if err := tx.Model(&Event{}).Where("run_id=? AND type='checkpoint_resumed'", r.ID).
		Count(&resumed).Error; err != nil {
		return err
	}
	if resumed >= int64(r.WorkerMaxAttempts-1) {
		return s.finishTx(tx, r, "agent_worker_interrupted")
	}
	accountSegment(r)
	r.ExecutionGeneration++
	r.Status, r.Phase = "queued", "queued"
	if err := tx.Model(r).Updates(map[string]any{
		"status": r.Status, "phase": r.Phase, "execution_generation": r.ExecutionGeneration,
		"segment_started_at": nil, "execution_milliseconds": r.ExecutionMilliseconds}).Error; err != nil {
		return err
	}
	if err := appendEvent(tx, r, "checkpoint_resumed", nil); err != nil {
		return err
	}
	return s.queueContinuation(tx, r, false)
}

func checkpointRecovery(tx *gorm.DB, r Run) (string, error) {
	var steps []Step
	if err := tx.Select("kind,name,call_id,status,outcome").Where("run_id=?", r.ID).
		Order("id").Find(&steps).Error; err != nil {
		return "", err
	}
	if len(steps) == 0 {
		return "resume", nil
	}
	tools := map[string]Step{}
	for _, step := range steps {
		if step.Kind == "model" && step.Status != "completed" {
			if step.Status == "sending" || step.Status == "received" {
				return "check_result", nil
			}
			return "new_run", nil
		}
		if step.Kind == "tool" {
			tools[step.CallID] = step
			if step.Status != "completed" && !recoverableTool(step.Name) {
				return "check_result", nil
			}
		}
	}
	msg, err := lastAssistant(tx, r.ID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "new_run", nil
	}
	if err != nil {
		return "", err
	}
	var a assistantMessage
	if err := json.Unmarshal(msg.Content, &a); err != nil {
		return "", err
	}
	return checkpointAction(a, tools), nil
}

func checkpointAction(a assistantMessage, tools map[string]Step) string {
	switch a.StopReason {
	case "stop":
		return "finish"
	case "toolUse":
		for _, block := range a.Content {
			if block.Type == "toolCall" && tools[block.ID].Status != "completed" && !recoverableTool(block.Name) {
				return "new_run"
			}
		}
		return "resume"
	default:
		return "new_run"
	}
}

func recoverableTool(name string) bool {
	switch currentToolName(name) {
	case createMediaTool, createMediaBatchTool, readCanvasTool, "canvas_read_text",
		"get_media_result", "list_available_models":
		return true
	default:
		return false
	}
}

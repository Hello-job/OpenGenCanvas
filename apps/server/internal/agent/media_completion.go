package agent

// Adapted from open-ai-canvas's executeCloudAgentRuntimeTool / settleCloudAgentMedia
// (MIT). See docs/licenses/open-ai-canvas-MIT.txt. A tool result is a completion
// receipt, not merely an admission receipt. Waiting uses our existing durable
// continuation and canonical canvas save instead of holding a worker or writing
// node data from a generation worker.

import (
	"context"
	"encoding/json"
	"errors"

	"gorm.io/gorm"
)

func settledMediaRuntime(revision string) bool {
	return revision == legacyMemoryRevision || revision == runtimeRevision || revision == imageCrewRuntime ||
		revision == codeAcceptanceRuntime || revision == imageAcceptanceRuntime
}

func (s *Service) mediaToolCompletionRequired(r Run) (bool, error) {
	var frozen struct {
		RuntimeRevision string `json:"runtimeRevision"`
	}
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &frozen); err != nil {
		return false, err
	}
	return settledMediaRuntime(frozen.RuntimeRevision), nil
}

func (s *Service) awaitMediaTool(ctx context.Context, step Step, operation *CanvasOperation) (json.RawMessage, error) {
	var result json.RawMessage
	paused := false
	terminalCode := ""
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		r, err := lockRun(tx, step.RunID)
		if err != nil {
			return err
		}
		var locked Step
		if err := tx.First(&locked, step.ID).Error; err != nil {
			return err
		}
		if locked.Status == "completed" {
			result = locked.Result
			return nil
		}
		var requests []MediaRequest
		if err := tx.Where("step_id = ? AND run_id = ? AND user_id = ?", step.ID, r.ID, r.UserID).Order("created_at,id").Find(&requests).Error; err != nil {
			return err
		}
		if len(requests) == 0 {
			return ErrInvalid
		}
		ids := make([]string, len(requests))
		for i := range requests {
			ids[i] = requests[i].ID
		}
		settled, err := s.mediaToolCompletionRequired(r)
		if err != nil {
			return err
		}
		settled = settled || locked.Name == "generate_media_batch"
		code := ""
		if settled {
			rows, status, err := s.mediaWaitState(tx, r, ids)
			if err != nil {
				return err
			}
			if status != "ready" {
				if err := s.pauseRun(tx, &r, status, "media", step.ID, ids); err != nil {
					return err
				}
				paused = true
				return nil
			}
			requests = rows
			code, err = s.settledMediaCode(tx, r, requests)
			if err != nil {
				return err
			}
		}
		value := map[string]any{"complete": settled && code == ""}
		if locked.Name == "generate_media_batch" {
			value["requests"] = requests
		} else {
			value["request"] = requests[0]
		}
		if operation != nil {
			value["canvasOperation"] = operationView(*operation)
		}
		if code != "" {
			value["error"], value["requiredAction"] = code, "report_to_user"
		}
		result = raw(map[string]any{"content": []any{map[string]any{"type": "text", "text": string(raw(value))}}, "details": value, "isError": code != ""})
		result, err = s.completeTool(tx, &r, &locked, locked.Name, code, result)
		if err == nil && (code == imageAcceptanceFailed || code == "media_generation_uncertain") {
			// The failed receipt and terminal state commit together. There is no new
			// model turn or retry budget after settling a mismatched batch.
			terminalCode = code
			return s.finishTx(tx, &r, code)
		}
		return err
	})
	if err == nil && paused {
		return nil, errPaused
	}
	if err == nil && terminalCode != "" {
		return nil, errors.New(terminalCode)
	}
	return result, err
}

func (s *Service) settledMediaCode(tx *gorm.DB, r Run, requests []MediaRequest) (string, error) {
	code := ""
	for _, request := range requests {
		switch {
		case request.Status == "rejected" || request.Status == "cancelled":
			code = "media_request_" + request.Status
		case request.Generation == nil || request.Generation.Status != "succeeded":
			code = "media_generation_failed"
			if request.Generation != nil && request.Generation.Status == "uncertain" {
				return "media_generation_uncertain", nil
			}
		case request.CanvasResultState == "deleted" || request.CanvasResultState == "superseded":
			code = "media_result_unsaved"
		}
	}
	acceptance, err := s.imageRunCode(tx, r, requests)
	if err != nil || code != "" {
		return code, err
	}
	return acceptance, nil
}

func (s *Service) imageRunCode(tx *gorm.DB, r Run, requests []MediaRequest) (string, error) {
	requirement, err := s.runImageRequirement(r)
	if err != nil || requirement == nil {
		return "", err
	}
	failed, err := recordImageAcceptance(tx, *requirement, requests)
	if err != nil {
		return "", err
	}
	if failed {
		return imageAcceptanceFailed, nil
	}
	if len(requests) != requirement.Spec.Count {
		return imageAcceptanceIncomplete, nil
	}
	return "", nil
}

func (s *Service) finalizeMedia(tx *gorm.DB, r *Run) (paused bool, code string, err error) {
	var ids []string
	if err := tx.Model(&MediaRequest{}).Where("run_id = ?", r.ID).
		Order("created_at,id").Pluck("id", &ids).Error; err != nil {
		return false, "", err
	}
	var rows []MediaRequest
	if len(ids) > 0 {
		var state string
		rows, state, err = s.mediaWaitState(tx, *r, ids)
		if err != nil {
			return false, "", err
		}
		if state != "ready" {
			return true, "", s.pauseRun(tx, r, state, "finalize", 0, ids)
		}
	}
	code, err = s.settledMediaCode(tx, *r, rows)
	if err != nil {
		return false, "", err
	}
	if code == "media_generation_uncertain" {
		return false, code, nil
	}
	if code != "" && code != imageAcceptanceFailed && code != imageAcceptanceIncomplete {
		code = "agent_pending_actions"
	}
	var operations int64
	err = tx.Model(&CanvasOperation{}).Where("run_id = ? AND status <> 'applied'", r.ID).Count(&operations).Error
	if operations > 0 || (r.MediaOptions.Followup != nil && len(ids) != 1) {
		code = "agent_pending_actions"
	}
	return false, code, err
}

package agent

import (
	"encoding/json"
	"errors"

	"gorm.io/gorm"
)

// A schema rejection is deterministic under a frozen tool definition. Carry the streak
// only from the immediately preceding tool receipt; waits and successful tools break it.
func (s *Service) recordArgumentFailure(tx *gorm.DB, r *Run, step *Step, snap snapshot,
	details map[string]any) (json.RawMessage, error) {
	const code = "invalid_tool_arguments"
	const warnAt = 3 // Versioned with the harness-v2 execution snapshot.
	count := 0
	if rev := runtimeFamily(snap.RuntimeRevision); rev == runtimeRevision || rev == imageCrewRuntime {
		count = 1
		var previous Step
		err := tx.Select("name,input_hash,error_code,result").Where("run_id=? AND kind='tool' AND id<?", r.ID, step.ID).
			Order("id DESC").Take(&previous).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, err
		}
		if previous.Name == step.Name && previous.InputHash == step.InputHash && previous.ErrorCode == code {
			var receipt struct {
				Details struct {
					Consecutive int `json:"consecutiveFailures"`
				} `json:"details"`
			}
			if err := json.Unmarshal(previous.Result, &receipt); err != nil {
				return nil, err
			}
			count += receipt.Details.Consecutive
		}
		details["consecutiveFailures"] = count
		if count == warnAt {
			details["recoveryHint"] = toolRepairHint(step.Name) + " 相同参数已连续失败三次。再次提交前请修正已指出的字段。"
		}
	}
	result, err := s.completeTool(tx, r, step, step.Name, code, toolResult(code, details))
	if err == nil && count > warnAt {
		err = s.finishTx(tx, r, "agent_no_progress")
	}
	return result, err
}

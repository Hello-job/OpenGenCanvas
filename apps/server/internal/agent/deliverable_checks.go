package agent

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"time"

	"gorm.io/gorm"
)

const codeCheckerRevision = "file-bytes-v1"

type DeliverableCheck struct {
	ID                  string    `json:"id" gorm:"primaryKey"`
	RequirementID       string    `json:"requirementId"`
	RequirementRevision int64     `json:"requirementRevision"`
	ExecutionStepID     int64     `json:"executionStepId"`
	ProjectID           string    `json:"projectId"`
	Revision            int64     `json:"revision"`
	OutputID            *string   `json:"outputId,omitempty"`
	ContentHash         string    `json:"contentHash"`
	CheckerRevision     string    `json:"checkerRevision"`
	Status              string    `json:"status"`
	ActualBytes         int64     `json:"actualBytes"`
	ErrorCode           string    `json:"errorCode"`
	CreatedAt           time.Time `json:"createdAt"`
}

func (DeliverableCheck) TableName() string { return "agent_deliverable_checks" }

func contentDigest(data []byte) string {
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:])
}

func codeOutput(tx *gorm.DB, r Run, p CodeProject, execution CodeExecution, path string) (*skillOutput, error) {
	if p.UserID != r.UserID || execution.RunID != r.ID || execution.ProjectID != p.ID ||
		execution.Revision != p.Revision || execution.Status != "succeeded" {
		return nil, ErrNotFound
	}
	var fileID string
	for _, file := range execution.Files {
		if file.Path == path {
			if fileID != "" {
				return nil, ErrInvalid
			}
			fileID = file.ID
		}
	}
	if fileID == "" {
		return nil, nil
	}
	var output skillOutput
	err := tx.First(&output, "id=? AND user_id=? AND run_id=? AND session_id=? AND step_id=? AND path=?",
		fileID, r.UserID, r.ID, p.SessionID, execution.StepID, path).Error
	return &output, lookup(err)
}

func evaluateCodeOutput(requirement CodeRequirement, execution CodeExecution, output *skillOutput) DeliverableCheck {
	check := DeliverableCheck{ID: id(), RequirementID: requirement.ID, RequirementRevision: requirement.Revision,
		ExecutionStepID: execution.StepID, ProjectID: execution.ProjectID, Revision: execution.Revision,
		CheckerRevision: codeCheckerRevision, Status: "failed", ActualBytes: -1, ErrorCode: "code_output_missing"}
	if output == nil {
		return check
	}
	check.OutputID, check.ContentHash = &output.ID, contentDigest(output.Data)
	check.ActualBytes = int64(len(output.Data))
	if check.ActualBytes != *requirement.Spec.ByteLength {
		check.ErrorCode = "code_output_bytes_mismatch"
	} else if requirement.Spec.NoTrailingNewline &&
		(bytes.HasSuffix(output.Data, []byte("\n")) || bytes.HasSuffix(output.Data, []byte("\r"))) {
		check.ErrorCode = "code_output_trailing_newline"
	} else {
		check.Status, check.ErrorCode = "passed", ""
	}
	return check
}

func (s *Service) checkCodeExecution(tx *gorm.DB, r Run, p CodeProject,
	execution CodeExecution) (*DeliverableCheck, error) {
	requirement, err := s.codeRequirement(tx, r)
	if err != nil || requirement == nil {
		return nil, err
	}
	output, err := codeOutput(tx, r, p, execution, requirement.Spec.Path)
	if err != nil {
		return nil, err
	}
	check := evaluateCodeOutput(*requirement, execution, output)
	var previous DeliverableCheck
	err = tx.Where("requirement_id=? AND execution_step_id=? AND checker_revision=?",
		requirement.ID, execution.StepID, codeCheckerRevision).First(&previous).Error
	if err == nil {
		// Persisted outputs and requirements are immutable. Changed bytes must never reuse an old pass.
		if previous.ContentHash != check.ContentHash || previous.Status != check.Status ||
			previous.RequirementRevision != check.RequirementRevision || previous.Revision != check.Revision ||
			previous.ProjectID != check.ProjectID || hash(previous.OutputID) != hash(check.OutputID) {
			return nil, errors.New("code_acceptance_evidence_changed")
		}
		return &previous, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	return &check, tx.Create(&check).Error
}

func (s *Service) validateCodePublication(tx *gorm.DB, r Run, publication CodePublication) error {
	var p CodeProject
	if err := tx.First(&p, "id=? AND user_id=?", publication.ProjectID, r.UserID).Error; err != nil {
		return lookup(err)
	}
	if p.Revision != publication.Revision || publication.RunID != r.ID {
		return ErrConflict
	}
	var execution CodeExecution
	if err := tx.First(&execution, "step_id=? AND run_id=?",
		publication.ExecutionStepID, r.ID).Error; err != nil {
		return lookup(err)
	}
	if hash(execution.Files) != hash(publication.Files) {
		return ErrConflict
	}
	check, err := s.checkCodeExecution(tx, r, p, execution)
	if err != nil {
		return err
	}
	if check != nil && check.Status != "passed" {
		return errors.New("code_acceptance_required")
	}
	return nil
}

func (s *Service) codeRepairAvailable(tx *gorm.DB, r Run) (bool, error) {
	requirement, err := s.codeRequirement(tx, r)
	if err != nil || requirement == nil {
		return true, err
	}
	var unknown int64
	if err := tx.Model(&CodeExecution{}).Where("status IN ? AND run_id IN (?)",
		[]string{"running", "uncertain"}, tx.Model(&Run{}).Select("id").
			Where("id=? OR root_run_id=?", runBudgetID(r), runBudgetID(r))).Count(&unknown).Error; err != nil {
		return false, err
	}
	if unknown > 0 {
		return false, errors.New("agent_result_uncertain")
	}
	var snap snapshot
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
		return false, err
	}
	var count int64
	err = tx.Model(&DeliverableCheck{}).Where("requirement_id=? AND status='failed'",
		requirement.ID).Count(&count).Error
	return count <= int64(snap.CodeRepairLimit), err
}

package agent

import (
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/skillruntime"
)

type codeRunInput struct {
	ExpectedRevision int64 `json:"expectedRevision"`
}
type codeAttempt struct {
	run        Run
	step       Step
	project    CodeProject
	delegation Delegation
	version    CodeVersion
	result     json.RawMessage
	claimed    bool
}

func (s *Service) runCodeTool(ctx context.Context, rid string, request rpc) (json.RawMessage, error) {
	attempt := &codeAttempt{}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return s.claimCodeExecution(tx, rid, request, attempt)
	})
	if err != nil || !attempt.claimed {
		return attempt.result, err
	}
	value,
		files,
		code := s.executeCode(ctx,
		attempt.run,
		attempt.project,
		attempt.delegation,
		attempt.version,
		request.Name)
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		attempt.result, err = s.finishCodeExecution(tx, attempt, request, value, files, code)
		return err
	})
	return attempt.result, err
}
func (s *Service) claimCodeExecution(tx *gorm.DB, rid string, request rpc, a *codeAttempt) error {
	var err error
	a.run, a.step, err = s.prepareTool(tx, rid, request.CallID, request.Name, request.Arguments)
	if err != nil {
		return err
	}
	if a.step.Status == "completed" {
		a.result = a.step.Result
		return nil
	}
	if a.step.Outcome != "pending" {
		return ErrConflict
	}
	a.project, a.delegation, err = codeProjectForRun(tx, a.run)
	if err != nil {
		return err
	}
	if request.Name == "code_runtime" {
		if decodeArgs(request.Arguments, &struct{}{}) != nil {
			return ErrInvalid
		}
		a.claimed = true
		return nil
	}
	var in codeRunInput
	code := ""
	if decodeArgs(request.Arguments, &in) != nil {
		code = "invalid_tool_arguments"
	} else if in.ExpectedRevision != a.project.Revision || a.project.Revision < 1 {
		code = "code_revision_changed"
	}
	if code != "" {
		a.result, err = s.completeTool(tx, &a.run, &a.step, request.Name, code, toolResult(code, nil))
		return err
	}
	replay, code, err := previousCodeExecution(tx, a)
	if err != nil {
		return err
	}
	if replay != nil || code != "" {
		a.result, err = s.completeTool(tx, &a.run, &a.step, request.Name, code, toolResult(code, replay))
		return err
	}
	available, err := s.codeRepairAvailable(tx, a.run)
	if err != nil {
		return err
	}
	if !available {
		a.result, err = s.completeTool(tx, &a.run, &a.step, request.Name,
			"code_repair_limit", toolResult("code_repair_limit", nil))
		return err
	}
	if err := tx.First(&a.version, "project_id=? AND revision=?", a.project.ID, a.project.Revision).Error; err != nil {
		return err
	}
	execution := CodeExecution{StepID: a.step.ID, RunID: a.run.ID, ProjectID: a.project.ID,
		Revision: a.project.Revision, Status: "running", Files: []CodeFile{}}
	if err := tx.Create(&execution).Error; err != nil {
		return err
	}
	a.claimed = true
	return nil
}
func previousCodeExecution(tx *gorm.DB, a *codeAttempt) (any, string, error) {
	var previous CodeExecution
	err := tx.Where("project_id=? AND revision=? AND status IN ?", a.project.ID, a.project.Revision,
		[]string{"running", "uncertain", "succeeded"}).Order("step_id DESC").First(&previous).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	// A concurrent delivery cannot close the in-flight original receipt.
	if previous.StepID == a.step.ID && previous.Status == "running" {
		return nil, "", ErrBusy
	}
	if previous.Status != "succeeded" {
		return nil, "code_execution_uncertain", nil
	}
	// A new child must execute its own fixed input manifest; a previous child is project history only.
	if previous.RunID != a.run.ID {
		return nil, "", nil
	}
	return map[string]any{"files": previous.Files,
			"projectId": previous.ProjectID,
			"revision":  previous.Revision},
		"",
		nil
}
func (s *Service) finishCodeExecution(tx *gorm.DB, a *codeAttempt, request rpc,
	value map[string]any, files []skillruntime.File, code string) (json.RawMessage, error) {
	current, receipt, err := s.prepareTool(tx, a.run.ID, request.CallID, request.Name, request.Arguments)
	if err != nil {
		return nil, err
	}
	if receipt.Status == "completed" {
		return receipt.Result, nil
	}
	if receipt.Outcome != "pending" {
		return nil, ErrConflict
	}
	outputRun := current
	outputRun.SessionID = a.project.SessionID
	links, err := saveSkillOutputs(tx, outputRun, receipt, files)
	if err != nil {
		return nil, err
	}
	if value == nil {
		value = map[string]any{}
	}
	value["files"], value["projectId"], value["revision"] = links, a.project.ID, a.version.Revision
	if request.Name == "code_run" {
		status := "succeeded"
		if code != "" {
			status = "failed"
		}
		err = tx.Model(&CodeExecution{}).Where("step_id=?", a.step.ID).
			Updates(map[string]any{"status": status, "files": raw(links)}).Error
		if err != nil {
			return nil, err
		}

		if code == "" {
			var execution CodeExecution
			if err := tx.First(&execution, "step_id=?", a.step.ID).Error; err != nil {
				return nil, err
			}
			check, err := s.checkCodeExecution(tx, current, a.project, execution)
			if err != nil {
				return nil, err
			}
			if check != nil {
				value["acceptance"] = check
				if check.Status != "passed" {
					code = "code_acceptance_required"
				}
			}
		}
	}
	return s.completeTool(tx, &current, &receipt, request.Name, code, toolResult(code, value))
}
func (s *Service) executeCode(ctx context.Context,
	r Run,
	p CodeProject,
	d Delegation,
	v CodeVersion,
	name string) (map[string]any,
	[]skillruntime.File,
	string) {
	if name == "code_runtime" {
		value, err := s.SkillSandbox.Capabilities(ctx)
		if err != nil {
			return nil, nil, "skill_runtime_unavailable"
		}
		return value, nil, ""
	}
	input := v.Program.runtime()
	inputRun := r
	inputRun.SessionID = p.SessionID
	total := 0
	for _, ref := range d.Inputs {
		body, err := s.skillRuntimeInput(ctx, inputRun, ref)
		if err != nil {
			return nil, nil, "skill_input_unavailable"
		}
		total += len(body)
		if total > 96<<20 {
			return nil, nil, "skill_input_too_large"
		}
		input.Inputs = append(input.Inputs, skillruntime.File{Path: ref.Path, Data: body})
	}
	out, err := s.SkillSandbox.Run(ctx, input)
	if errors.Is(err, skillruntime.ErrUnavailable) {
		return nil, nil, "skill_runtime_unavailable"
	}
	if err != nil {
		return nil, nil, "skill_runtime_failed"
	}
	code := ""
	if out.ExitCode != 0 || out.Error != "" {
		code = "skill_script_failed"
	}
	return map[string]any{"exitCode": out.ExitCode, "stdout": out.Stdout, "diagnostic": out.Error}, out.Files, code
}

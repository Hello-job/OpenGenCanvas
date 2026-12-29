package agent

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/platform"
)

type Delegation struct {
	ID                string          `json:"id" gorm:"primaryKey"`
	ParentRunID       string          `json:"parentRunId"`
	StepID            int64           `json:"stepId"`
	ChildRunID        string          `json:"childRunId"`
	ProjectID         *string         `json:"projectId"`
	DraftArtifactID   *string         `json:"-"`
	AdoptedArtifactID *string         `json:"-"`
	InputHash         string          `json:"-"`
	Title             string          `json:"title"`
	Brief             string          `json:"-"`
	Inputs            []skillInputRef `json:"-" gorm:"serializer:json;type:jsonb"`
	CreatedAt         time.Time       `json:"createdAt"`
}

func (Delegation) TableName() string { return "agent_delegations" }

type DelegationView struct {
	Direction string   `json:"direction,omitempty"`
	Todos     TodoList `json:"todos"`
	Delegation
	Run          Run               `json:"run"`
	Steps        []Step            `json:"steps"`
	Interactions []Interaction     `json:"interactions"`
	Publications []CodePublication `json:"publications"`
}
type delegationInput struct {
	Title            string          `json:"title"`
	Brief            string          `json:"brief"`
	ProjectID        string          `json:"projectId"`
	ExpectedRevision int64           `json:"expectedRevision"`
	Inputs           []skillInputRef `json:"inputs"`
}

func delegationDefinition() toolDefinition {
	return toolDefinition{"delegate_code", "编程子任务", "Delegate one self-contained programming brief. " +
		"Include confirmed creative decisions and acceptance criteria. New project: omit projectId and use " +
		"expectedRevision=0. Continue only a project returned in this conversation, with its latest revision. " +
		"Inputs are a bounded allowlist of owned assets or session outputs. This call durably waits for the " +
		"same child; never resubmit a pending or uncertain brief. The child cannot generate media or delegate.",
		object(map[string]any{"title": textSchema(100), "brief": textSchema(12000),
			"projectId":        map[string]any{"type": "string", "format": "uuid"},
			"expectedRevision": map[string]any{"type": "integer", "minimum": 0},
			"inputs":           codeInputsSchema()}, "title", "brief", "expectedRevision", "inputs")}
}
func (s *Service) delegationTool(tx *gorm.DB, r *Run, step *Step, args json.RawMessage) (any, string, error) {
	var in delegationInput
	if decodeArgs(args, &in) != nil || strings.TrimSpace(in.Title) == "" || len([]rune(in.Title)) > 100 ||
		strings.TrimSpace(in.Brief) == "" || len(in.Brief) > 24000 || in.ExpectedRevision < 0 ||
		(in.ProjectID != "" && !validID(in.ProjectID)) || len(in.Inputs) > 16 {
		return nil, "invalid_tool_arguments", nil
	}
	d, child, err := s.delegatedChild(tx, r, step, hash(in), func(nested *gorm.DB) (Delegation, error) {
		return s.createDelegation(nested, *r, *step, in)
	})
	if err != nil {
		return delegationToolError(err)
	}
	publications := []CodePublication{}
	if err := tx.Where("run_id=?", child.ID).Order("created_at,id").Find(&publications).Error; err != nil {
		return nil, "", err
	}
	var project CodeProject
	if err := tx.First(&project, "id=?", d.ProjectID).Error; err != nil {
		return nil, "", err
	}
	value := map[string]any{"delegationId": d.ID, "childRunId": child.ID, "projectId": d.ProjectID,
		"status": child.Status, "errorCode": child.ErrorCode, "publications": publications,
		"revision": project.Revision, "complete": child.Status == "succeeded", "retryAllowed": false}
	return value, childOutcome(child), nil
}

func (s *Service) delegatedChild(tx *gorm.DB, r *Run, step *Step, inputHash string,
	create func(*gorm.DB) (Delegation, error),
) (Delegation, Run, error) {
	var d Delegation
	var child Run
	err := tx.Where("parent_run_id = ? AND (step_id = ? OR input_hash = ?)", r.ID, step.ID, inputHash).First(&d).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		// Rejected proposals must leave no project, session or queued child behind.
		err = tx.Transaction(func(nested *gorm.DB) error {
			d, err = create(nested)
			return err
		})
	}
	if err != nil {
		return d, child, err
	}
	if err := tx.First(&child, "id=? AND user_id=? AND parent_run_id=?",
		d.ChildRunID, r.UserID, r.ID,
	).Error; err != nil {
		return d, child, err
	}
	if active(child) {
		if err := s.pauseRun(tx, r, "waiting_external", "delegation", step.ID, []string{d.ID}); err != nil {
			return d, child, err
		}
		return d, child, errPaused
	}
	return d, child, nil
}

func childOutcome(child Run) string {
	if child.Status == "succeeded" {
		return ""
	}
	return "agent_child_" + child.Status
}

func delegationToolError(err error) (any, string, error) {
	if errors.Is(err, ErrConflict) || errors.Is(err, ErrInvalid) || errors.Is(err, ErrNotFound) ||
		errors.Is(err, ErrBusy) || errors.Is(err, errCreativeInputLimit) {
		return nil, err.Error(), nil
	}
	return nil, "", err
}

func (s *Service) delegationSnapshot(tx *gorm.DB, parent Run) (snapshot, error) {
	var snap snapshot
	if parent.AgentID != "main" || parent.ParentRunID != nil {
		return snap, ErrInvalid
	}
	if err := s.Models.OpenExecution(parent.ID, parent.EncryptedSnapshot, &snap); err != nil {
		return snap, err
	}
	if snap.OrchestrationVersion != orchestrationVersion {
		return snap, ErrInvalid
	}
	// The same account lock as acceptance protects the active-root count. Children do not add root slots.
	if err := platform.LockUser(tx, parent.UserID); err != nil {
		return snap, err
	}
	var count int64
	if err := tx.Model(&Delegation{}).Where("parent_run_id=?", parent.ID).Count(&count).Error; err != nil {
		return snap, err
	}
	var uncertain int64
	if err := tx.Model(&Run{}).Where("parent_run_id=? AND status='uncertain'",
		parent.ID).Count(&uncertain).Error; err != nil {
		return snap, err
	}
	if uncertain > 0 {
		return snap, ErrConflict
	}
	if count >= 4 {
		return snap, ErrBusy
	}
	return snap, nil
}

func (s *Service) createDelegation(tx *gorm.DB, parent Run, step Step, in delegationInput) (Delegation, error) {
	d := Delegation{}
	snap, err := s.delegationSnapshot(tx, parent)
	if err != nil {
		return d, err
	}
	if err := s.validateCodeInputs(tx, parent, in.Inputs); err != nil {
		return d, err
	}
	project, err := prepareCodeProject(tx, parent, in)
	if err != nil {
		return d, err
	}
	d = Delegation{ID: id(), ParentRunID: parent.ID, StepID: step.ID, ProjectID: &project.ID,
		InputHash: hash(in), Title: in.Title, Brief: in.Brief, Inputs: in.Inputs}
	text := string(raw(map[string]any{"brief": in.Brief, "projectId": project.ID,
		"revision": project.Revision, "inputs": in.Inputs}))
	snap = isolatedChildSnapshot(snap)
	if snap.ImageRequirement != nil {
		// Only the root can create and accept image generation requests.
		snap.ImageRequirement, snap.RuntimeRevision = nil, runtimeRevision
	}
	err = s.persistDelegation(tx, parent, &d, snap, "code", text)
	return d, err
}

func isolatedChildSnapshot(snap snapshot) snapshot {
	snap.Memory, snap.MediaFollowup, snap.MediaModels = nil, nil, nil
	snap.SkillID, snap.SkillRevision, snap.Instructions, snap.SkillPackageDigest = "", "", "", ""
	snap.SkillArchive, snap.SkillStyle, snap.Plugins = nil, nil, nil
	snap.PluginProtocol = 0
	return snap
}

func (s *Service) persistDelegation(tx *gorm.DB, parent Run, d *Delegation, snap snapshot, role, text string) error {
	snap.Alternatives = nil
	session := Session{ID: id(),
		UserID:   parent.UserID,
		ModelID:  parent.ModelID,
		Title:    d.Title,
		Internal: true,
		Revision: 1}
	if canvasID := runCanvasID(parent); canvasID != "" {
		session.CanvasID = &canvasID
	}
	if err := tx.Create(&session).Error; err != nil {
		return err
	}
	child := Run{
		ID: id(), SessionID: session.ID, UserID: parent.UserID, RequestID: id(), InputHash: d.InputHash, Turn: 1,
		ModelID: parent.ModelID, ModelRevision: parent.ModelRevision, ConnectionID: parent.ConnectionID,
		RootRunID: parent.RootRunID, ParentRunID: &parent.ID, AgentID: role, Status: "queued", Phase: "queued",
		RecoveryAction: "none", WorkerMaxAttempts: parent.WorkerMaxAttempts, BillingProtocol: parent.BillingProtocol,
		MediaOptions: MediaOptions{Context: parent.MediaOptions.Context}, ExecutionSource: parent.ExecutionSource}
	sealed, err := s.Models.SealExecution(child.ID, snap)
	if err != nil {
		return err
	}
	child.EncryptedSnapshot = sealed
	if err := tx.Create(&child).Error; err != nil {
		return err
	}
	d.ChildRunID = child.ID
	// Text-only briefs have an empty asset allowlist. The JSON column is NOT NULL.
	if d.Inputs == nil {
		d.Inputs = []skillInputRef{}
	}
	if err := tx.Create(d).Error; err != nil {
		return err
	}
	if err := s.message(tx, child.ID, "user", raw(map[string]string{"text": text}),
		map[string]any{"role": "user", "content": text, "timestamp": time.Now().UnixMilli()}); err != nil {
		return err
	}
	if err := appendEvent(tx, &child, "run_queued", nil); err != nil {
		return err
	}
	return s.queueContinuation(tx, &child, false)
}
func delegationReady(tx *gorm.DB, r Run) (bool, error) {
	var count int64
	err := tx.Model(&Run{}).Where("parent_run_id=? AND status IN ?", r.ID,
		[]string{"queued", "running", "waiting_input", "waiting_approval", "waiting_external"}).Count(&count).Error
	return count == 0, err
}
func (s *Service) stopChildren(tx *gorm.DB, parent Run) error {
	var children []Run
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("parent_run_id=?", parent.ID).
		Order("id").Find(&children).Error; err != nil {
		return err
	}
	for i := range children {
		if !active(children[i]) {
			continue
		}
		children[i].StopRequested = true
		if err := tx.Model(&children[i]).Update("stop_requested", true).Error; err != nil {
			return err
		}
		if err := s.finishTx(tx, &children[i], "agent_stopped"); err != nil {
			return err
		}
	}
	return nil
}
func delegationViews(tx *gorm.DB, r Run) ([]DelegationView, error) {
	rows := []Delegation{}
	views := []DelegationView{}
	if err := tx.Where("parent_run_id=?", r.ID).Order("created_at,id").Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		v := DelegationView{Delegation: row,
			Steps:        []Step{},
			Interactions: []Interaction{},
			Publications: []CodePublication{}}
		if err := tx.First(&v.Run, "id=? AND user_id=?", row.ChildRunID, r.UserID).Error; err != nil {
			return nil, err
		}
		if err := tx.Where("run_id=?", row.ChildRunID).Order("id").Find(&v.Steps).Error; err != nil {
			return nil, err
		}
		if err := tx.Where("run_id=?", row.ChildRunID).Order("created_at,id").Find(&v.Interactions).Error; err != nil {
			return nil, err
		}
		if err := tx.Where("run_id=?", row.ChildRunID).Order("created_at,id").Find(&v.Publications).Error; err != nil {
			return nil, err
		}
		var session Session
		if err := tx.First(&session, "id=?", v.Run.SessionID).Error; err != nil {
			return nil, err
		}
		var err error
		v.Todos, err = readTodos(tx, session)
		if err != nil {
			return nil, err
		}
		if imageCrewChild(v.Run) && v.Run.Status == "succeeded" {
			draft, err := delegatedCreativeArtifact(tx, row, v.Run)
			if err != nil {
				return nil, err
			}
			v.Direction = draft.Content
		}
		views = append(views, v)
	}
	return views, nil
}
func (s *Service) prepareOrchestrationFinish(tx *gorm.DB, r *Run, code string) (string, error) {
	if code == "" {
		var err error
		code, err = s.orchestrationFinishCode(tx, *r)
		if err != nil {
			return code, err
		}
	}
	if r.ParentRunID == nil && (code != "" || r.StopRequested) {
		if err := s.stopChildren(tx, *r); err != nil {
			return code, err
		}
	}
	err := tx.Model(&CodeExecution{}).Where("run_id=? AND status='running'", r.ID).Update("status", "uncertain").Error
	return code, err
}

func (s *Service) orchestrationFinishCode(tx *gorm.DB, r Run) (string, error) {
	passed, err := s.codeAcceptanceSatisfied(tx, r)
	if err != nil {
		return "", err
	}
	if !passed {
		return "code_acceptance_required", nil
	}
	if r.AgentID == "code" {
		var n int64
		err := tx.Table("agent_code_publications p").
			Joins("JOIN agent_code_projects c ON c.id=p.project_id AND c.revision=p.revision").
			Where("p.run_id=?", r.ID).Count(&n).Error
		if err != nil {
			return "", err
		}
		if n == 0 {
			return "code_publication_required", nil
		}
	}
	if creativeChild(r) || imageCrewChild(r) {
		var count int64
		err := tx.Model(&Delegation{}).Where(
			"child_run_id=? AND draft_artifact_id IS NOT NULL", r.ID,
		).Count(&count).Error
		if err != nil {
			return "", err
		}
		if count == 0 {
			if imageCrewChild(r) {
				return "image_direction_required", nil
			}
			return "creative_draft_required", nil
		}
	}
	if r.ParentRunID == nil {
		return rootDelegationFinishCode(tx, r.ID)
	}
	return "", nil
}

func rootDelegationFinishCode(tx *gorm.DB, runID string) (string, error) {
	var children []Run
	if err := tx.Where("parent_run_id=? AND status<>'succeeded'", runID).Find(&children).Error; err != nil {
		return "", err
	}
	for _, child := range children {
		if child.Status == "uncertain" {
			return "agent_child_uncertain", nil
		}
	}
	if len(children) > 0 {
		return "agent_child_incomplete", nil
	}
	var pending int64
	if err := tx.Model(&Delegation{}).Where(
		"parent_run_id=? AND draft_artifact_id IS NOT NULL AND adopted_artifact_id IS NULL", runID,
	).Count(&pending).Error; err != nil {
		return "", err
	}
	if pending > 0 {
		return "creative_adoption_required", nil
	}
	return "", nil
}

package agent

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/plugins"
)

type toolDefinition plugins.Tool

func object(properties map[string]any, required ...string) map[string]any {
	if properties == nil {
		properties = map[string]any{}
	}
	if required == nil {
		required = []string{}
	}
	return map[string]any{"type": "object",
		"properties":           properties,
		"required":             required,
		"additionalProperties": false}
}
func toolDefinitions(r Run) []toolDefinition {
	canvasTools := []toolDefinition{}
	if r.SkillID != "" {
		canvasTools = append(canvasTools, skillFileDefinition())
		canvasTools = append(canvasTools, skillRuntimeDefinitions()...)
	}
	if runCanvasID(r) != "" {
		canvasTools = append(canvasTools, canvasDefinitions()...)
	}
	return append([]toolDefinition{
		mediaModelDiscovery(),
		{"get_session_artifact",
			"读取会话草稿",
			"Read a previously saved creative draft in this session by ID.",
			object(map[string]any{"artifactId": map[string]any{"type": "string",
				"minLength": 36,
				"maxLength": 36}},
				"artifactId")},

		{"save_creative_draft", "保存创作草稿",
			"Save a text draft in this session independently of Todo planning. No Todo is required. " +
				"An optional Todo can reference this saved draft later without saving another copy. " +
				"Does not generate media or modify a canvas.", object(map[string]any{
				"title":   map[string]any{"type": "string", "minLength": 1, "maxLength": 100},
				"content": map[string]any{"type": "string", "minLength": 1, "maxLength": 16000},
			}, "title", "content")},
	}, append(append(append(todoDefinitions(), mediaDefinitions()...), canvasTools...),
		continuationDefinitions()...)...)
}

type block struct {
	Type      string          `json:"type"`
	Text      string          `json:"text,omitempty"`
	ID        string          `json:"id,omitempty"`
	Name      string          `json:"name,omitempty"`
	Arguments json.RawMessage `json:"arguments,omitempty"`
}
type assistantMessage struct {
	StepID     int64   `json:"stepId,omitempty"`
	Role       string  `json:"role"`
	Content    []block `json:"content"`
	StopReason string  `json:"stopReason"`
}

func decodeArgs(data json.RawMessage, v any) error {
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if len(bytes.TrimSpace(data)) == 0 || bytes.TrimSpace(data)[0] != '{' {
		return ErrInvalid
	}
	if e := d.Decode(v); e != nil {
		return e
	}
	var extra any
	if e := d.Decode(&extra); e != io.EOF {
		return ErrInvalid
	}
	return nil
}
func lockRun(tx *gorm.DB, id string) (Run, error) {
	var r Run
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&r, "id = ?", id).Error; e != nil {
		return r, e
	}
	if r.Status != "running" || r.StopRequested {
		return r, errors.New("agent_stopped")
	}
	if generation,
		ok := tx.Statement.Context.Value(generationKey{}).(int64); ok &&
		generation != r.ExecutionGeneration {
		return r, errors.New("agent_stopped")
	}
	if e := userActive(tx, r.UserID); e != nil {
		return r, e
	}
	return r, nil
}
func lastAssistant(tx *gorm.DB, runID string) (Message, error) {
	var m Message
	e := tx.Where("run_id = ? AND role = 'assistant'", runID).Order("id DESC").First(&m).Error
	return m, e
}
func pendingTools(tx *gorm.DB, runID string) (bool, error) {
	m, e := lastAssistant(tx, runID)
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if e != nil {
		return false, e
	}
	var a assistantMessage
	if json.Unmarshal(m.Content, &a) != nil {
		return false, ErrInvalid
	}
	for _, b := range a.Content {
		if b.Type != "toolCall" {
			continue
		}
		var n int64
		if e := tx.Model(&Step{}).Where("run_id = ? AND kind = 'tool' AND call_id = ? AND status = 'completed'",
			runID,
			b.ID).Count(&n).Error; e != nil {
			return false, e
		}
		if n != 1 {
			return true, nil
		}
	}
	return false, nil
}
func decodeAssistantMessage(private json.RawMessage) (assistantMessage, error) {
	var a assistantMessage
	if len(private) > 512*1024 || json.Unmarshal(private, &a) != nil || a.Role != "assistant" || len(a.Content) > 64 {
		return a, ErrInvalid
	}
	if a.StopReason != "stop" && a.StopReason != "toolUse" && a.StopReason != "length" {
		return a, errors.New("agent_model_failed")
	}
	return a, nil
}

func (s *Service) checkpoint(tx *gorm.DB, rid string, private json.RawMessage) error {
	r, e := lockRun(tx, rid)
	if e != nil {
		return e
	}
	a, e := decodeAssistantMessage(private)
	if e != nil {
		return e
	}
	public := assistantMessage{Role: "assistant", Content: []block{}, StopReason: a.StopReason}
	var snap snapshot
	if e := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); e != nil {
		return e
	}
	calls := map[string]bool{}
	for _, b := range a.Content {
		switch b.Type {
		case "text":
			if len(b.Text) > 65536 {
				return ErrInvalid
			}
			public.Content = append(public.Content, block{Type: "text", Text: b.Text})
		case "thinking": // Provider-private reasoning is encrypted in the original message only.
		case "toolCall":
			// A length-limited response is not a complete executable proposal.
			if a.StopReason == "length" {
				continue
			}
			if b.ID == "" || len(b.ID) > 256 || calls[b.ID] || len(b.Arguments) > 65536 {
				return ErrInvalid
			}
			calls[b.ID] = true
			found := false
			for _, t := range executionDefinitions(snap, r) {
				if t.Name == b.Name {
					found = true
				}
			}
			if !found {
				return errors.New("agent_tool_not_allowed")
			}
			public.Content = append(public.Content, b)
		default:
			return ErrInvalid
		}
	}
	if len(calls) > 16 {
		return errors.New("agent_tool_limit")
	}
	// Reusing an ID across different assistant messages would make transcript replay ambiguous.
	if len(calls) > 0 {
		ids := make([]string, 0, len(calls))
		for callID := range calls {
			ids = append(ids, callID)
		}
		var previous int64
		if e := tx.Model(&Step{}).Where("run_id = ? AND kind = 'tool' AND call_id IN ?",
			rid,
			ids).Count(&previous).Error; e != nil {
			return e
		}
		if previous > 0 {
			return errors.New("agent_duplicate_tool_call")
		}
	}
	var step Step
	if e := tx.Where("run_id = ? AND kind = 'model' AND status = 'received'",
		rid).Order("id DESC").First(&step).Error; e != nil {
		return e
	}
	public.StepID = step.ID
	if e := s.message(tx, rid, "assistant", raw(public), private); e != nil {
		return e
	}
	now := time.Now().UTC()
	step.Status, step.Outcome, step.FinishedAt = "completed", "success", &now
	if a.StopReason == "length" {
		step.Outcome = "error"
		step.ErrorCode = "agent_output_limit"
	}
	if e := tx.Model(&step).Updates(map[string]any{"status": step.Status,
		"outcome":     step.Outcome,
		"error_code":  step.ErrorCode,
		"finished_at": now}).Error; e != nil {
		return e
	}
	return appendEvent(tx, &r, "model_finished", &step)
}
func (s *Service) prepareTool(tx *gorm.DB, rid, callID, name string, args json.RawMessage) (Run, Step, error) {
	r, e := lockRun(tx, rid)
	if e != nil {
		return r, Step{}, e
	}
	if e := s.authorizeTool(tx, r, name); e != nil {
		return r, Step{}, e
	}
	var existing Step
	e = tx.Where("run_id = ? AND kind = 'tool' AND call_id = ?", rid, callID).First(&existing).Error
	canonical, err := canonicalToolArguments(args)
	if err != nil {
		return r, Step{}, err
	}
	inputHash := hash([]any{name, canonical})
	if e == nil {
		if existing.InputHash != inputHash && existing.InputHash != hash([]any{name, args}) {
			return r, Step{}, ErrConflict
		}
		return r, existing, nil
	}
	if !errors.Is(e, gorm.ErrRecordNotFound) {
		return r, Step{}, e
	}
	m, e := lastAssistant(tx, rid)
	if e != nil {
		return r, Step{}, e
	}
	var a assistantMessage
	if json.Unmarshal(m.Content, &a) != nil {
		return r, Step{}, ErrInvalid
	}
	if a.StopReason == "length" {
		return r, Step{}, errors.New("agent_output_limit")
	}
	allowed := false
	for _, b := range a.Content {
		if b.Type == "toolCall" && b.ID == callID && b.Name == name && sameToolArguments(b.Arguments, args) {
			allowed = true
		}
	}
	if !allowed {
		return r, Step{}, ErrInvalid
	}
	if e := lockStepBudget(tx, r); e != nil {
		return r, Step{}, e
	}
	var count int64
	if e := executionSteps(tx, r, "tool").Count(&count).Error; e != nil {
		return r, Step{}, e
	}
	policy, e := s.policyForRun(r)
	if e != nil {
		return r, Step{}, e
	}
	if count >= int64(policy.Task.AgentToolCalls) {
		return r, Step{}, errors.New("agent_tool_limit")
	}
	now := time.Now().UTC()
	step := Step{RunID: rid,
		Kind:        "tool",
		CallID:      callID,
		Name:        name,
		InputHash:   inputHash,
		Status:      "sending",
		Outcome:     "pending",
		Attempt:     1,
		MaxAttempts: 1,
		StartedAt:   &now}
	if name != "get_todo_list" && name != "update_todo_list" {
		step.TaskID = r.TaskID
	}
	if e := tx.Create(&step).Error; e != nil {
		return r, Step{}, e
	}
	r.Phase = "tool"
	if e := tx.Model(&r).Update("phase", r.Phase).Error; e != nil {
		return r, Step{}, e
	}
	if e := appendEvent(tx, &r, "tool_started", &step); e != nil {
		return r, Step{}, e
	}
	return r, step, nil
}
func (s *Service) startTool(tx *gorm.DB, rid, callID, name string, args json.RawMessage) error {
	_, _, e := s.prepareTool(tx, rid, callID, name, args)
	return e
}
func (s *Service) tool(tx *gorm.DB, rid, callID, name string, args json.RawMessage) (json.RawMessage, error) {
	r, step, e := s.prepareTool(tx, rid, callID, name, args)
	if e != nil {
		return nil, e
	}
	if step.Status == "completed" {
		return step.Result, nil
	}
	if step.Outcome != "pending" {
		return nil, ErrConflict
	}
	if orchestrationTool(name) {
		return s.runOrchestrationTool(tx, &r, &step, name, args)
	}
	// A durable canvas dependency may be re-entered after the worker was released.
	// Its immutable proposal already exists; never create a second media request.
	var proposed int64
	if e := tx.Model(&CanvasOperation{}).Where("step_id = ?", step.ID).Count(&proposed).Error; e != nil {
		return nil, e
	}
	if proposed > 0 {
		return nil, nil
	}
	if isMediaGenerationTool(name) {
		var requests int64
		if e := tx.Model(&MediaRequest{}).Where("step_id = ?", step.ID).Count(&requests).Error; e != nil {
			return nil, e
		}
		if requests > 0 {
			return nil, nil
		}
	}
	var value any
	code := ""
	handler := currentToolName(name)
	switch handler {
	case "studio_read_scene", "studio_build_scene", "studio_edit_scene":
		value, code, e = s.studioTool(tx, r, step, name, args)
		if e != nil {
			return nil, e
		}
	case "director_read_scene",
		"director_list_assets",
		"director_prepare_scene",
		"director_apply",
		"director_build_model":
		value, code, e = s.directorTool(tx, r, name, args)
		if e != nil {
			return nil, e
		}
	case "request_user_input", "wait_for_media":
		value, code, e = s.continuationTool(tx, &r, &step, name, args)
		if e != nil {
			return nil, e
		}
	case readCanvasTool, "canvas_read_text", proposeEditsTool, arrangeCanvasTool, "canvas_get_operation":
		value, code, e = s.canvasTool(tx, &r, &step, handler, args)
		if e != nil {
			return nil, e
		}
	case createMediaBatchTool:
		value, code, e = s.mediaBatchTool(tx, &r, &step, args)
		if e != nil {
			return nil, e
		}
	case createMediaTool, "get_media_result":
		value, code, e = s.mediaTool(tx, &r, &step, handler, args)
		if e != nil {
			return nil, e
		}
	case "get_todo_list", "update_todo_list":
		value, code, e = s.todoTool(tx, &r, &step, name, args)
		if e != nil {
			return nil, e
		}
	case ipReview:
		var snap snapshot
		if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
			return nil, err
		}
		value, code, e = checkIPDelivery(tx, r, snap, args)
		if e != nil {
			return nil, e
		}
	case "read_skill_file":
		value, code, e = s.readSkillTool(tx, r, args)
		if e != nil {
			return nil, e
		}
	case "list_available_models":
		value, code, e = s.discoverMediaModels(tx, r, args)
		if e != nil {
			return nil, e
		}
	case "get_session_artifact":
		var in struct {
			ArtifactID string `json:"artifactId"`
		}
		if decodeArgs(args, &in) != nil || !validID(in.ArtifactID) {
			code = "invalid_tool_arguments"
			break
		}
		var artifact Artifact
		e := tx.Where("id = ? AND session_id = ?", in.ArtifactID, r.SessionID).First(&artifact).Error
		if errors.Is(e, gorm.ErrRecordNotFound) {
			code = "artifact_not_found"
			break
		}
		if e != nil {
			return nil, e
		}
		value = artifact
	case "save_creative_draft":
		var in struct {
			Title   string `json:"title"`
			Content string `json:"content"`
		}
		if decodeArgs(args,
			&in) != nil ||
			len(strings.TrimSpace(in.Title)) == 0 ||
			len([]rune(in.Title)) > 100 ||
			len(strings.TrimSpace(in.Content)) == 0 ||
			len(in.Content) > 64000 ||
			len([]rune(in.Content)) > 16000 {
			code = "invalid_tool_arguments"
			break
		}
		artifact := Artifact{ID: id(), SessionID: r.SessionID, RunID: r.ID, Title: in.Title, Content: in.Content}
		if e := tx.Create(&artifact).Error; e != nil {
			return nil, e
		}
		value = map[string]any{"artifactId": artifact.ID,
			"title":    artifact.Title,
			"revision": hash(artifact.Content),
			"saved":    true}
	default:
		return nil, ErrInvalid
	}
	if code != "" && value == nil {
		value = map[string]any{"error": code}
	}
	result := toolResult(code, value)
	resultLimit := toolResultMaxBytes
	if strings.HasPrefix(name, "studio_") {
		resultLimit = 512 * 1024
	}
	if len(result) > resultLimit {
		return nil, fmt.Errorf("agent_tool_result_limit")
	}
	if code == "" {
		if isMediaGenerationTool(name) {
			settled, err := s.mediaToolCompletionRequired(r)
			if err != nil {
				return nil, err
			}
			if settled || handler == createMediaBatchTool {
				return result, nil
			}
		}
		var n int64
		if err := tx.Model(&CanvasOperation{}).Where("step_id = ? AND status = ?",
			step.ID,
			"pending").Count(&n).Error; err != nil {
			return nil, err
		}
		if n > 0 {
			return result, nil
		}
	}
	return s.completeTool(tx, &r, &step, name, code, result)
}

func (s *Service) completeTool(tx *gorm.DB, r *Run, step *Step, name, code string, result json.RawMessage) (json.RawMessage, error) {
	now := time.Now().UTC()
	step.Status, step.Result, step.Outcome, step.ErrorCode, step.FinishedAt = "completed", result, "success", code, &now
	if code != "" {
		step.Outcome = "error"
	}
	if e := tx.Model(step).Updates(map[string]any{"status": step.Status,
		"result":      result,
		"outcome":     step.Outcome,
		"error_code":  code,
		"finished_at": now}).Error; e != nil {
		return nil, e
	}
	var data map[string]any
	if json.Unmarshal(result, &data) != nil {
		return nil, ErrInvalid
	}
	data["role"] = "toolResult"
	data["toolCallId"] = step.CallID
	data["toolName"] = name
	data["timestamp"] = time.Now().UnixMilli()
	if e := s.message(tx, r.ID, "toolResult", raw(data), data); e != nil {
		return nil, e
	}
	if e := appendEvent(tx, r, "tool_finished", step); e != nil {
		return nil, e
	}
	if code == "studio_revision_changed" && strings.HasPrefix(name, "studio_") {
		// Commit the failed receipt and terminal run together. No subsequent model
		// call can repair this run's frozen scene or overwrite newer user edits.
		if e := s.finishTx(tx, r, code); e != nil {
			return nil, e
		}
	}
	return result, nil
}

// Pi can reject a tool schema before invoking its executor. Record that result too;
// raw validator exceptions are neither trusted as events nor exposed to the client.
func (s *Service) rejectTool(tx *gorm.DB, rid, callID, name string, args json.RawMessage,
	refs []toolIssueRef) (json.RawMessage, error) {
	r, step, e := s.prepareTool(tx, rid, callID, name, args)
	if e != nil {
		return nil, e
	}
	if step.Status == "completed" {
		return step.Result, nil
	}
	if step.Outcome != "pending" {
		return nil, ErrConflict
	}
	code := "invalid_tool_arguments"
	var snap snapshot
	if e := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); e != nil {
		return nil, e
	}
	issues := []toolIssue{}
	for _, def := range executionDefinitions(snap, r) {
		if def.Name == name {
			issues = schemaToolIssues(def, refs)
			break
		}
	}
	details := toolErrorDetails(code, issues, toolRepairHint(name))
	return s.recordArgumentFailure(tx, &r, &step, snap, details)
}

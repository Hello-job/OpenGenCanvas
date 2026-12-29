package agent

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/outbound"
	"opengencanvas.local/server/internal/studio"
)

func outputLimit(snap snapshot) int {
	policy := runPolicy(snap).Task
	limit := policy.AgentOutputTokens
	// Missing means a previously accepted snapshot, whose original budget stays frozen.
	if snap.Studio != nil && policy.StudioOutputTokens > 0 {
		limit = policy.StudioOutputTokens
	}
	return snap.Config.OutputLimit(limit)
}
func (s *Service) dispatch(ctx context.Context, runID string, snap snapshot, payload json.RawMessage) (json.RawMessage, error) {
	return s.dispatchPurpose(ctx, runID, snap, payload, false, nil)
}
func (s *Service) dispatchPurpose(ctx context.Context, runID string, snap snapshot, payload json.RawMessage, compact bool, forward func(string) error) (responseData json.RawMessage, dispatchErr error) {
	var body map[string]json.RawMessage
	if len(payload) > 1024*1024 || json.Unmarshal(payload, &body) != nil {
		return nil, ErrInvalid
	}
	for key := range body {
		switch key {
		case "model", "messages", "tools", "tool_choice", "stream", "stream_options", "max_tokens", "max_completion_tokens", "reasoning_effort", "thinking":
		default:
			return nil, ErrInvalid
		}
	}
	var messages []map[string]json.RawMessage
	if json.Unmarshal(body["messages"], &messages) != nil || len(messages) == 0 || len(messages) > 512 {
		return nil, ErrInvalid
	}
	var ownedRun Run
	if e := s.DB.ORM.WithContext(ctx).First(&ownedRun, "id = ?", runID).Error; e != nil {
		return nil, e
	}
	if len(snap.Alternatives) > 0 || snap.UpstreamModel == "gpt-6.3-astra" {
		var current snapshot
		if err := s.Models.OpenExecution(ownedRun.ID, ownedRun.EncryptedSnapshot, &current); err != nil {
			return nil, err
		}
		if current.Route.ChannelModelID != snap.Route.ChannelModelID || current.Astra != nil {
			snap = current
		}
	}
	tools, err := encodeExecutionTools(executionDefinitions(snap, ownedRun))
	if err != nil {
		return nil, err
	}
	// Deliberately conservative byte budget: no lossy trimming of DeepSeek reasoning/tool pairs.
	budget := len(body["messages"])
	if budget+len(tools)+outputLimit(snap)+1024 > *snap.Config.ContextWindow {
		return nil, errors.New("agent_context_limit")
	}
	body["model"] = raw(snap.UpstreamModel)
	body["stream"] = raw(true)
	body["tools"] = tools
	delete(body, "tool_choice")
	delete(body, "max_tokens")
	delete(body, "max_completion_tokens")
	body[snap.Config.MaxTokensField] = raw(outputLimit(snap))
	delete(body, "stream_options")
	if snap.Config.IncludeUsage {
		body["stream_options"] = raw(map[string]bool{"include_usage": true})
	}
	delete(body, "reasoning_effort")
	delete(body, "thinking")
	if snap.Config.ReasoningEffort != "provider-default" {
		body["reasoning_effort"] = raw(snap.Config.ReasoningEffort)
		if snap.Config.CompatibilityProfile == "deepseek-chat-v1" {
			body["thinking"] = raw(map[string]string{"type": "enabled"})
		}
	}
	if directorUsesNonThinking(snap) || studioUsesNonThinking(snap) {
		body["thinking"] = raw(map[string]string{"type": "disabled"})
	}
	endpoint := strings.TrimRight(snap.BaseURL, "/") + "/chat/completions"
	if err := s.validateChatEndpoint(snap, endpoint); err != nil {
		return nil, err
	}
	if nativeVideo(snap) {
		var err error
		body, endpoint, err = s.nativeScriptRequest(ctx, ownedRun, snap)
		if err != nil {
			return nil, err
		}
		if _, err := outbound.ValidateURL(endpoint); err != nil {
			return nil, err
		}
	} else {
		// Keep the conservative tool budget during image resolution, including
		// for requests that omit the declarations on the wire.
		if err := s.resolveVision(ctx, ownedRun, snap, body); err != nil {
			return nil, err
		}
		if compact || snap.ToolFreePrompt != "" || (snap.Director != nil && !directorChat(snap)) {
			delete(body, "tools")
		}
	}
	var step Step
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		r, e := lockRun(tx, runID)
		if e != nil {
			return e
		}
		if snap.Studio != nil {
			project, err := studio.LockProject(tx, r.UserID, snap.Studio.ProjectID)
			if err != nil {
				return err
			}
			if !studioBaseUnchanged(project, snap.Studio) {
				return studio.ErrConflict
			}
		}
		pending, e := pendingTools(tx, runID)
		if e != nil {
			return e
		}
		if pending {
			return ErrInvalid
		}
		var previous []Step
		if e := tx.Where("run_id = ? AND kind = 'model'", runID).Find(&previous).Error; e != nil {
			return e
		}
		if err := checkModelBudget(tx, r, snap); err != nil {
			return err
		}
		for _, p := range previous {
			if p.Status != "completed" {
				return errors.New("agent_result_uncertain")
			}
		}
		now := time.Now().UTC()
		step = Step{RunID: runID, Kind: "model", TaskID: r.TaskID, CallID: strconv.Itoa(len(previous) + 1), InputHash: hash(body), Status: "sending", Outcome: "pending", Attempt: 1, MaxAttempts: 1, StartedAt: &now}
		if compact {
			step.Name = "context_compaction"
		}
		if e := tx.Create(&step).Error; e != nil {
			return e
		}
		if e := s.beginModelBilling(tx, r, snap, &step, compact); e != nil {
			return e
		}
		if r.BillingProtocol != 0 {
			record := chatAttempt(r, step, snap, 1)
			if e := tx.Create(&record).Error; e != nil {
				return e
			}
		}
		r.Phase = "model"
		if e := tx.Model(&r).Update("phase", r.Phase).Error; e != nil {
			return e
		}
		return appendEvent(tx, &r, "model_started", &step)
	})
	if e != nil {
		return nil, e
	}
	billing := modelBillingReceipt{outcome: "failed"}
	defer func() {
		if e := s.finishModelBilling(ctx, ownedRun, step, snap, billing, dispatchErr); e != nil {
			dispatchErr = e
		}
	}()
	requestCtx, cancel := context.WithTimeout(ctx, time.Duration(min(runPolicy(snap).Task.AgentStepTimeoutSeconds, snap.Timeout))*time.Second)
	defer cancel()
	response, e := s.sendRoutedChat(requestCtx, &ownedRun, step, &snap, endpoint, body, &billing)
	if e != nil {
		return nil, e
	}
	defer response.Body.Close()
	billing.requestID, e = s.saveGatewayRequestID(ctx, ownedRun, snap, step, response)
	if e != nil {
		return nil, e
	}
	if response.StatusCode != 200 {
		code := "agent_upstream_rejected"
		if response.StatusCode == 401 || response.StatusCode == 403 {
			code = "agent_upstream_unauthorized"
		}
		if response.StatusCode == 429 {
			code = "agent_upstream_rate_limited"
		}
		// 5xx may be a post-acceptance failure. Preserve sending for uncertain disposition.
		if rejectedChatResponse(response.StatusCode) {
			billing.outcome = "rejected"
			if e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
				// A definitive rejection can arrive while stop is being requested. Preserve that fact.
				var r Run
				if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&r, "id = ?", runID).Error; e != nil {
					return e
				}
				// A recovered worker may already have finalized this run. A late
				// response from the old process must not append after run_finished.
				if !active(r) {
					return errors.New("agent_stopped")
				}
				now := time.Now().UTC()
				step.Status, step.Outcome, step.ErrorCode, step.FinishedAt = "rejected", "error", code, &now
				if e := tx.Model(&step).Updates(map[string]any{"status": step.Status, "outcome": step.Outcome, "error_code": code, "finished_at": now}).Error; e != nil {
					return e
				}
				return appendEvent(tx, &r, "model_finished", &step)
			}); e != nil {
				return nil, e
			}
		}
		return nil, errors.New(code)
	}
	responseReader := mappedChatResponse(response.Body, snap.Config.ResponseMapping)
	if nativeVideo(snap) {
		converted, err := nativeResponseSSE(response.Body)
		if err != nil {
			if err.Error() == "agent_output_limit" {
				billing.outcome = "settled"
			} else if err.Error() == "agent_upstream_rejected" {
				billing.outcome = "rejected"
			}
			if err.Error() == "agent_upstream_rejected" || err.Error() == "agent_output_limit" {
				if e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
					r, e := lockRun(tx, runID)
					if e != nil {
						return e
					}
					if !active(r) {
						return errors.New("agent_stopped")
					}
					now := time.Now().UTC()
					step.Status = "rejected"
					step.Outcome = "error"
					step.ErrorCode = err.Error()
					step.FinishedAt = &now
					if e := tx.Model(&step).Updates(map[string]any{"status": "rejected", "outcome": "error", "error_code": err.Error(), "finished_at": now}).Error; e != nil {
						return e
					}
					return appendEvent(tx, &r, "model_finished", &step)
				}); e != nil {
					return nil, e
				}
			}
			return nil, err
		}
		responseReader = bytes.NewReader(converted)
	}
	data, e := s.readModelOutput(requestCtx, runID, &step, responseReader, forward, compact)
	if e != nil || len(data) > 8*1024*1024 {
		return nil, errors.New("agent_upstream_unknown")
	}
	usage, e := validateSSE(data)
	if e == nil || e.Error() == "agent_output_limit" {
		billing.outcome, billing.usage = "settled", usage
	}
	if e != nil {
		if e.Error() == "agent_output_limit" {
			if saveErr := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
				r, err := lockRun(tx, runID)
				if err != nil {
					return err
				}
				if !active(r) {
					return errors.New("agent_stopped")
				}
				now := time.Now().UTC()
				step.Status, step.Outcome, step.ErrorCode, step.FinishedAt = "completed", "error", "agent_output_limit", &now
				if err := tx.Model(&step).Updates(map[string]any{"status": step.Status, "outcome": step.Outcome, "error_code": step.ErrorCode, "usage": usage, "finished_at": now}).Error; err != nil {
					return err
				}
				return appendEvent(tx, &r, "model_finished", &step)
			}); saveErr != nil {
				return nil, saveErr
			}
		}
		return nil, e
	}
	e = s.recordModelResponse(ctx, runID, &step, response.Body, usage)
	if e != nil {
		return nil, e
	}
	if forward != nil {
		return nil, nil
	}
	return raw(map[string]any{"body": string(data)}), nil
}

func (s *Service) recordModelResponse(ctx context.Context, runID string, step *Step,
	body io.Reader, usage json.RawMessage) error {
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		current, e := lockRun(tx, runID)
		if e != nil {
			return e
		}
		if stream, ok := body.(*astraStream); ok && stream.firstCall != "" && len(stream.items) > 0 {
			var frozen snapshot
			if err := s.Models.OpenExecution(runID, current.EncryptedSnapshot, &frozen); err != nil {
				return err
			}
			if frozen.Astra == nil || frozen.Astra.RunID != runID {
				frozen.Astra = &astraContinuation{RunID: runID, ByCall: make(map[string][]json.RawMessage)}
			}
			frozen.Astra.ByCall[stream.firstCall] = stream.items
			sealed, err := s.Models.SealExecution(runID, frozen)
			if err != nil {
				return err
			}
			if err = tx.Model(&current).Update("encrypted_snapshot", sealed).Error; err != nil {
				return err
			}
		}
		return tx.Model(step).Updates(map[string]any{"status": "received", "usage": usage}).Error
	})
}

func (s *Service) readModelOutput(
	ctx context.Context, runID string, step *Step, reader io.Reader, forward func(string) error, compact bool,
) ([]byte, error) {
	if compact {
		return readExecutionSSE(reader, func(string) error { return nil }, forward, nil)
	}
	protection, _ := ctx.Value(systemPromptProtectionKey{}).(*systemPromptProtection)
	preview := protectedPromptStream{protection: protection, publish: func(delta string) error {
		return s.recordPreview(ctx, runID, step, delta)
	}}
	reasoning := protectedPromptStream{protection: protection, publish: func(delta string) error {
		return s.recordReasoning(ctx, runID, step, delta)
	}}
	data, err := readExecutionSSE(reader, func(phase string) error {
		return s.observePhase(ctx, runID, phase, step)
	}, forward, preview.append, reasoning.append)
	if err != nil {
		return nil, err
	}
	if err := reasoning.finish(); err != nil {
		return nil, err
	}
	return data, preview.finish()
}

func validateSSE(data []byte) (json.RawMessage, error) {
	scan := bufio.NewScanner(bytes.NewReader(data))
	scan.Buffer(make([]byte, 4096), 8*1024*1024)
	done, finished, truncated := false, false, false
	var usage json.RawMessage
	for scan.Scan() {
		line := strings.TrimSpace(scan.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		value := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if value == "[DONE]" {
			done = true
			continue
		}
		var chunk struct {
			Choices []struct {
				FinishReason *string `json:"finish_reason"`
			} `json:"choices"`
			Usage map[string]json.RawMessage `json:"usage"`
			Error json.RawMessage            `json:"error"`
		}
		if json.Unmarshal([]byte(value), &chunk) != nil || chunk.Error != nil {
			return nil, errors.New("agent_upstream_unknown")
		}
		for _, c := range chunk.Choices {
			if c.FinishReason != nil && *c.FinishReason != "" {
				finished = true
				if *c.FinishReason == "length" {
					truncated = true
				}
			}
		}
		if chunk.Usage != nil {
			if clean := credits.SanitizeUsage(raw(chunk.Usage)); string(clean) != "{}" {
				usage = clean
			}
		}
	}
	if scan.Err() != nil || !done || !finished {
		return nil, fmt.Errorf("agent_upstream_unknown")
	}
	if truncated {
		return usage, errors.New("agent_output_limit")
	}
	return usage, nil
}

func readProgressSSE(reader io.Reader, observe func(string) error) ([]byte, error) {
	return readExecutionSSE(reader, observe, nil, nil)
}
func readExecutionSSE(reader io.Reader, observe func(string) error, forward func(string) error, preview func(string) error, reasoning ...func(string) error) ([]byte, error) {
	var data bytes.Buffer
	scan := bufio.NewScanner(io.TeeReader(io.LimitReader(reader, 8*1024*1024+1), &data))
	scan.Buffer(make([]byte, 4096), 8*1024*1024)
	seen := map[string]bool{}
	var pending strings.Builder
	var pendingReasoning strings.Builder
	lastFlush := time.Time{}
	flush := func() error {
		if pendingReasoning.Len() > 0 && len(reasoning) > 0 {
			if e := reasoning[0](pendingReasoning.String()); e != nil {
				return e
			}
			pendingReasoning.Reset()
		}
		if pending.Len() == 0 || preview == nil {
			lastFlush = time.Now()
			return nil
		}
		if e := preview(pending.String()); e != nil {
			return e
		}
		pending.Reset()
		lastFlush = time.Now()
		return nil
	}
	for scan.Scan() {
		line := scan.Bytes()
		if forward != nil {
			if e := forward(string(line) + "\n"); e != nil {
				return nil, e
			}
		}
		if len(reasoning) > 0 {
			pendingReasoning.WriteString(chunkReasoning(line))
		}
		if pendingReasoning.Len() > 0 && (time.Since(lastFlush) >= 100*time.Millisecond || pendingReasoning.Len() >= 2048) {
			if e := flush(); e != nil {
				return nil, e
			}
		}
		if preview != nil {
			pending.WriteString(chunkText(line))
			if pending.Len() > 0 && (time.Since(lastFlush) >= 100*time.Millisecond || pending.Len() >= 2048) {
				if e := flush(); e != nil {
					return nil, e
				}
			}
		}
		for _, phase := range chunkPhases(scan.Bytes()) {
			if seen[phase] || (phase == "thinking" && seen["responding"]) {
				continue
			}
			seen[phase] = true
			if e := observe(phase); e != nil {
				return nil, e
			}
		}
	}
	if e := flush(); e != nil {
		return nil, e
	}
	if scan.Err() != nil || data.Len() > 8*1024*1024 {
		return nil, errors.New("agent_upstream_unknown")
	}
	return data.Bytes(), nil
}
func chunkText(line []byte) string {
	line = bytes.TrimSpace(line)
	if !bytes.HasPrefix(line, []byte("data:")) {
		return ""
	}
	var chunk struct {
		Choices []struct {
			Index int `json:"index"`
			Delta struct {
				Content string `json:"content"`
			} `json:"delta"`
		} `json:"choices"`
	}
	if json.Unmarshal(bytes.TrimSpace(line[5:]), &chunk) != nil {
		return ""
	}
	var text strings.Builder
	for _, c := range chunk.Choices {
		if c.Index == 0 {
			text.WriteString(c.Delta.Content)
		}
	}
	return text.String()
}
func chunkPhases(line []byte) []string {
	line = bytes.TrimSpace(line)
	if !bytes.HasPrefix(line, []byte("data:")) {
		return nil
	}
	var chunk struct {
		Choices []struct {
			Delta struct {
				ReasoningContent string `json:"reasoning_content"`
				Reasoning        string `json:"reasoning"`
				Content          string `json:"content"`
			} `json:"delta"`
		} `json:"choices"`
	}
	if json.Unmarshal(bytes.TrimSpace(line[5:]), &chunk) != nil {
		return nil
	}
	phases := []string{}
	for _, c := range chunk.Choices {
		if c.Delta.ReasoningContent != "" || c.Delta.Reasoning != "" {
			phases = append(phases, "thinking")
		}
		if c.Delta.Content != "" {
			phases = append(phases, "responding")
		}
	}
	return phases
}

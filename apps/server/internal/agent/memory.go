package agent

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"io"
	"net/http"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/outbound"
	"opengencanvas.local/server/internal/platform"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

type memoryOperation struct {
	ID              string
	RunID           string
	Action          string
	Status          string
	EncryptedResult []byte
	ErrorCode       string
	CreatedAt       time.Time
}

func (memoryOperation) TableName() string { return "agent_memory_operations" }

type memoryCall struct {
	ConnectionID string
	Usage        json.RawMessage `gorm:"type:jsonb"`
	ID           int64
	OperationID  string
	Kind         string
	Status       string
	CreatedAt    time.Time
}

func (memoryCall) TableName() string { return "agent_memory_calls" }

func (s *Service) memoryContext(ctx context.Context, r Run, snap snapshot, action string) (json.RawMessage, error) {
	if snap.Memory == nil {
		return raw([]any{}), nil
	}
	if s.MemoryDatabaseURL == "" {
		return nil, errors.New("agent_memory_unavailable")
	}
	canvasID := runCanvasID(r)
	// Reauthorize every operation, including resumed executions.
	if _, e := canvas.New(s.DB.ORM).Get(ctx, r.UserID, canvasID); e != nil {
		return nil, e
	}
	var message Message
	if e := s.DB.ORM.WithContext(ctx).Where("run_id=? AND role='user'", r.ID).Order("id").First(&message).Error; e != nil {
		return nil, e
	}
	var prompt struct {
		Text       string       `json:"text"`
		Parts      []PromptPart `json:"parts"`
		ImageOrder []string     `json:"imageOrder"`
	}
	// Only the user's typed statement, never uploaded documents/tool output/private reasoning.
	if json.Unmarshal(message.Content, &prompt) != nil {
		return nil, ErrInvalid
	}
	text := prompt.Text
	if prompt.Parts != nil {
		canonical, _, _, err := serializePrompt(prompt.Parts, prompt.ImageOrder)
		if err != nil {
			return nil, err
		}
		text = canonical
	}
	operation := memoryOperation{ID: id(), RunID: r.ID, Action: action, Status: "running"}
	cached := false
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, e := lockRun(tx, r.ID); e != nil {
			return e
		}
		var previous memoryOperation
		e := tx.Where("run_id=? AND action=?", r.ID, action).First(&previous).Error
		if e == nil {
			operation = previous
			cached = true
			return nil
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		return tx.Create(&operation).Error
	})
	if e != nil {
		return nil, e
	}
	if cached {
		if operation.Status != "completed" {
			return nil, errors.New("agent_memory_uncertain")
		}
		var result json.RawMessage
		e = s.Models.OpenExecution("memory:"+operation.ID, operation.EncryptedResult, &result)
		return result, e
	}
	result, e := s.runMemoryProcess(ctx, r, *snap.Memory, operation, text)
	if e != nil {
		// Do not replay a partially written memory operation or an uncertain provider POST.
		update := s.DB.ORM.WithContext(context.WithoutCancel(ctx)).Model(&operation).Updates(map[string]any{"status": "failed", "error_code": "agent_memory_failed"}).Error
		if update != nil {
			return nil, update
		}
		return nil, errors.New("agent_memory_failed")
	}
	encrypted, e := s.Models.SealExecution("memory:"+operation.ID, result)
	if e != nil {
		return nil, e
	}
	e = s.DB.ORM.WithContext(ctx).Model(&operation).Updates(map[string]any{"status": "completed", "encrypted_result": encrypted}).Error
	return result, e
}
func (s *Service) runMemoryProcess(ctx context.Context, r Run, m memorySnapshot, op memoryOperation, text string) (json.RawMessage, error) {
	// Serialize Mem0's read/compare/update cycle within the owning canvas, across chats.
	connection, e := s.DB.SQL.Conn(ctx)
	if e != nil {
		return nil, e
	}
	defer connection.Close()
	scope := hash([]string{r.UserID, runCanvasID(r), m.Namespace})
	if _, e = connection.ExecContext(ctx, "SELECT pg_advisory_lock(hashtextextended($1,91))", scope); e != nil {
		return nil, e
	}
	defer func() {
		_, _ = connection.ExecContext(context.WithoutCancel(ctx), "SELECT pg_advisory_unlock(hashtextextended($1,91))", scope)
	}()
	cmd := exec.CommandContext(ctx, s.Node, filepath.Join(filepath.Dir(s.RuntimePath), "memory-entry.js"))
	cmd.Env = []string{"PATH=/usr/local/bin:/usr/bin:/bin", "NODE_ENV=production", "MEM0_TELEMETRY=false"}
	cmd.Stderr = io.Discard
	input, e := cmd.StdinPipe()
	if e != nil {
		return nil, e
	}
	output, e := cmd.StdoutPipe()
	if e != nil {
		return nil, e
	}
	if e = cmd.Start(); e != nil {
		return nil, e
	}
	defer func() { _ = input.Close(); _ = cmd.Process.Kill(); _ = cmd.Wait() }()
	enc := json.NewEncoder(input)
	nodes := []string{}
	if r.MediaOptions.Context != nil {
		nodes = r.MediaOptions.Context.SelectedNodeIDs
	}
	references, e := runPromptImages(s.DB.ORM.WithContext(ctx), r)
	if e != nil {
		return nil, e
	}
	if e = enc.Encode(map[string]any{"type": "start", "action": op.Action, "databaseURL": s.MemoryDatabaseURL, "dimensions": m.Setting.EmbeddingDimensions, "scope": scope, "text": text, "metadata": map[string]any{"runId": r.ID, "sessionId": r.SessionID, "canvasId": runCanvasID(r), "nodeIds": nodes, "references": references}}); e != nil {
		return nil, e
	}
	scan := bufio.NewScanner(output)
	scan.Buffer(make([]byte, 4096), 2*1024*1024)
	calls := 0
	for scan.Scan() {
		var q struct {
			ID     int             `json:"id"`
			Type   string          `json:"type"`
			Body   json.RawMessage `json:"body"`
			Result json.RawMessage `json:"result"`
		}
		if json.Unmarshal(scan.Bytes(), &q) != nil {
			return nil, ErrInvalid
		}
		if q.Type == "done" {
			if len(q.Result) > 65536 {
				return nil, ErrInvalid
			}
			return q.Result, nil
		}
		if q.Type != "embedding" && q.Type != "llm" {
			return nil, ErrInvalid
		}
		calls++
		if calls > 64 {
			return nil, ErrInvalid
		}
		value, e := s.memoryDispatch(ctx, r, m, op, q.Type, q.Body)
		if e != nil {
			return nil, e
		}
		if e = enc.Encode(map[string]any{"id": q.ID, "result": value}); e != nil {
			return nil, e
		}
	}
	return nil, errors.New("agent_memory_failed")
}
func (s *Service) memoryDispatch(ctx context.Context, r Run, m memorySnapshot, op memoryOperation, kind string, payload json.RawMessage) (responseData json.RawMessage, memoryErr error) {
	var body map[string]json.RawMessage
	if len(payload) > 256*1024 || json.Unmarshal(payload, &body) != nil {
		return nil, ErrInvalid
	}
	connection := m.Embedding
	path := "/embeddings"
	if kind == "llm" {
		connection = m.Extraction
		path = "/chat/completions"
		var messages []map[string]any
		if len(body) != 1 || json.Unmarshal(body["messages"], &messages) != nil || len(messages) == 0 || len(messages) > 16 {
			return nil, ErrInvalid
		}
		if len(payload)+4096 > *m.ExtractionConfig.ContextWindow {
			return nil, errors.New("agent_context_limit")
		}
		body["model"] = raw(m.ExtractionModel)
		body["stream"] = raw(false)
		body[m.ExtractionConfig.MaxTokensField] = raw(min(4096, *m.ExtractionConfig.MaxOutputTokens))
		body["response_format"] = raw(map[string]string{"type": "json_object"})
		if m.ExtractionConfig.ReasoningEffort != "provider-default" {
			body["reasoning_effort"] = raw(m.ExtractionConfig.ReasoningEffort)
			if m.ExtractionConfig.CompatibilityProfile == "deepseek-chat-v1" {
				body["thinking"] = raw(map[string]string{"type": "enabled"})
			}
		}

	} else {
		var texts []string
		if len(body) != 1 || json.Unmarshal(body["input"], &texts) != nil || len(texts) == 0 || len(texts) > 32 {
			return nil, ErrInvalid
		}
		body["model"] = raw(m.Setting.EmbeddingModel)
		body["encoding_format"] = raw("float")
	}
	endpoint := strings.TrimRight(connection.BaseURL, "/") + path
	if _, e := outbound.ValidateURL(endpoint); e != nil {
		return nil, e
	}
	call := memoryCall{OperationID: op.ID, Kind: kind, Status: "sending", ConnectionID: connection.ID}
	e := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, e := lockRun(tx, r.ID); e != nil {
			return e
		}
		var operation memoryOperation
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&operation, "id=? AND status='running'", op.ID).Error; e != nil {
			return e
		}
		ok, e := platform.ChannelAvailable(tx, connection.ID, connection.Concurrency, r.ID)
		if e != nil {
			return e
		}
		if !ok {
			return ErrBusy
		}
		if e := tx.Create(&call).Error; e != nil {
			return e
		}
		return beginMemoryBillingTx(tx, r, m, call, hash(body))
	})
	if e != nil {
		return nil, e
	}
	billing := modelBillingReceipt{outcome: "failed"}
	defer func() {
		if e := s.finishMemoryBilling(ctx, r, call, connection, billing); e != nil {
			memoryErr = e
		}
	}()
	requestCtx, cancel := context.WithTimeout(ctx, time.Duration(min(180, connection.Timeout))*time.Second)
	defer cancel()
	req, e := http.NewRequestWithContext(requestCtx, http.MethodPost, endpoint, bytes.NewReader(raw(body)))
	if e != nil {
		return nil, e
	}
	req.GetBody = nil
	for k, v := range connection.Headers {
		req.Header.Set(k, v)
	}
	req.Header.Set("Authorization", "Bearer "+connection.APIKey)
	req.Header.Set("Content-Type", "application/json")
	if e := s.advanceMemoryBilling(ctx, r, call, "sent", nil, nil); e != nil {
		return nil, e
	}
	billing.outcome = "uncertain"
	response, e := s.Client.Do(req)
	if e != nil {
		return nil, e
	}
	defer response.Body.Close()
	billing.requestID = response.Header.Get("X-Oneapi-Request-Id")
	if response.StatusCode != 200 {
		if response.StatusCode < 500 {
			billing.outcome = "rejected"
			if e := s.DB.ORM.WithContext(context.WithoutCancel(ctx)).Model(&call).Update("status", "rejected").Error; e != nil {
				return nil, e
			}
		}
		return nil, errors.New("agent_memory_provider_rejected")
	}
	data, e := io.ReadAll(io.LimitReader(response.Body, 2*1024*1024+1))
	if e != nil || len(data) > 2*1024*1024 {
		return nil, ErrInvalid
	}
	var result json.RawMessage
	if kind == "llm" {
		var completion struct {
			Choices []struct {
				Message struct {
					Content string `json:"content"`
				} `json:"message"`
				FinishReason string `json:"finish_reason"`
			} `json:"choices"`
		}
		if json.Unmarshal(data, &completion) != nil || len(completion.Choices) != 1 || completion.Choices[0].FinishReason != "stop" || !json.Valid([]byte(completion.Choices[0].Message.Content)) {
			return nil, ErrInvalid
		}
		var extraction struct {
			Memory []struct {
				Text string `json:"text"`
			} `json:"memory"`
		}
		if json.Unmarshal([]byte(completion.Choices[0].Message.Content), &extraction) != nil || extraction.Memory == nil || len(extraction.Memory) > 8 {
			return nil, ErrInvalid
		}
		for _, fact := range extraction.Memory {
			if strings.TrimSpace(fact.Text) == "" || len(fact.Text) > 6000 {
				return nil, ErrInvalid
			}
		}
		result = raw(map[string]string{"content": completion.Choices[0].Message.Content})
	} else {
		var response struct {
			Data []struct {
				Index     int       `json:"index"`
				Embedding []float64 `json:"embedding"`
			} `json:"data"`
		}
		var texts []string
		_ = json.Unmarshal(body["input"], &texts)
		if json.Unmarshal(data, &response) != nil || len(response.Data) != len(texts) {
			return nil, ErrInvalid
		}
		vectors := make([][]float64, len(texts))
		for _, v := range response.Data {
			if v.Index < 0 || v.Index >= len(vectors) || vectors[v.Index] != nil || len(v.Embedding) != m.Setting.EmbeddingDimensions {
				return nil, ErrInvalid
			}
			vectors[v.Index] = v.Embedding
		}
		result = raw(vectors)
	}
	var envelope struct {
		Usage json.RawMessage `json:"usage"`
	}
	_ = json.Unmarshal(data, &envelope)
	billing.outcome, billing.usage = "settled", credits.SanitizeUsage(envelope.Usage)
	updates := map[string]any{"status": "completed", "usage": billing.usage}
	if e = s.DB.ORM.WithContext(ctx).Model(&call).Updates(updates).Error; e != nil {
		return nil, e
	}
	return result, nil
}

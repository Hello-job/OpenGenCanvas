package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/metering"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/legacy"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/platform"
)

type trialArgs struct {
	ID string `json:"id"`
}

func (trialArgs) Kind() string            { return "opengencanvas.admin.model-trial.v1" }
func (a trialArgs) KindAliases() []string { return legacy.JobKinds(a.Kind()) }

type trialWorker struct {
	river.WorkerDefaults[trialArgs]
	s *Service
}

func (w *trialWorker) Timeout(*river.Job[trialArgs]) time.Duration { return 12 * time.Minute }

type trialChat struct {
	Image     string `json:",omitempty"`
	ToolProbe bool   `json:",omitempty"`
	Snapshot  snapshot
	Prompt    string
	Output    int
	ReceiptID string
}
type trialResult struct {
	state, text, receipt string
	usage                json.RawMessage
	bill                 *metering.Receipt
}

func (w *trialWorker) Work(ctx context.Context, job *river.Job[trialArgs]) error {
	s := w.s
	var row modelTrial
	var call trialChat
	send := false
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return s.prepareTrial(tx, job.Args.ID, &row, &call, &send)
	})
	if err != nil {
		return err
	}
	if send {
		result := s.callTrial(ctx, call)
		call.ReceiptID = result.receipt
		if err = s.finishTrial(context.WithoutCancel(ctx), &row, call, result); err != nil {
			return err
		}
		if result.state == "succeeded" && result.bill == nil && call.ReceiptID != "" {
			return river.JobSnooze(30 * time.Second)
		}
		return nil
	}
	if row.Status == "succeeded" && call.ReceiptID != "" && time.Since(row.CreatedAt) < 24*time.Hour {
		return s.refreshTrial(ctx, row, call)
	}
	return nil
}

func (s *Service) prepareTrial(tx *gorm.DB, id string, row *modelTrial, call *trialChat, send *bool) error {
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("kind='chat' AND id=?", id).
		Take(row).Error; err != nil {
		return err
	}
	if row.Status == "submitting" {
		// A previous attempt may have reached the provider. Never repeat its POST.
		if err := credits.AdvanceExecutionTx(tx, row.BusinessID, "uncertain",
			"trial_interrupted", nil); err != nil {
			return err
		}
		return tx.Model(row).Update("status", "uncertain").Error
	}
	if row.Status != "queued" && row.Status != "succeeded" {
		return nil
	}
	if row.Status == "queued" && time.Since(row.CreatedAt) > 15*time.Minute {
		return cancelTrial(tx, row, "trial_queue_timeout")
	}
	if err := s.Models.OpenExecution("trial:"+row.ID, row.EncryptedInput, call); err != nil {
		if row.Status == "queued" {
			return cancelTrial(tx, row, "trial_snapshot_invalid")
		}
		return err
	}
	if row.Status == "succeeded" {
		return nil
	}

	return claimTrial(tx, row, call.Snapshot.Concurrency, send)
}

func claimTrial(tx *gorm.DB, row *modelTrial, limit int, send *bool) error {
	if err := platform.CheckCurrentRoute(tx, row.ConnectionID, row.ModelID); err != nil {
		if errors.Is(err, platform.ErrCircuit) {
			return cancelTrial(tx, row, "trial_route_unavailable")
		}
		return err
	}
	if err := trialAdmin(tx, row.ActorID); err != nil {
		if errors.Is(err, credits.ErrForbidden) {
			return cancelTrial(tx, row, "trial_actor_disabled")
		}
		return err
	}
	ok, err := platform.ChannelAvailable(tx, row.ConnectionID, limit, "")
	if err != nil {
		return err
	}
	if !ok {
		return river.JobSnooze(3 * time.Second)
	}
	if err := credits.AdvanceExecutionTx(tx, row.BusinessID, "sent", "trial_sent", nil); err != nil {
		return err
	}
	*send = true
	return tx.Model(row).Update("status", "submitting").Error
}

func cancelTrial(tx *gorm.DB, row *modelTrial, reason string) error {
	if err := credits.AdvanceExecutionTx(tx, row.BusinessID, "rejected", reason, nil); err != nil {
		return err
	}
	return tx.Model(row).Update("status", "failed").Error
}

func (s *Service) refreshTrial(ctx context.Context, row modelTrial, call trialChat) error {
	bill, usage := s.modelBill(ctx, call.Snapshot, call.ReceiptID)
	if bill == nil {
		return river.JobSnooze(10 * time.Minute)
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := credits.RecordSupplierBillTx(tx, row.BusinessID, bill); err != nil {
			return err
		}
		return credits.AdvanceExecutionTx(tx, row.BusinessID, "settled", "trial_receipt", usage)
	})
}

func (s *Service) finishTrial(ctx context.Context, row *modelTrial, call trialChat, r trialResult) error {
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := credits.RecordSupplierBillTx(tx, row.BusinessID, r.bill); err != nil {
			return err
		}
		outcome := r.state
		if outcome == "succeeded" {
			outcome = "settled"
		}
		if outcome == "failed" {
			outcome = "rejected"
		}
		if err := credits.AdvanceExecutionTx(tx, row.BusinessID, outcome, "trial_"+r.state, r.usage); err != nil {
			return err
		}
		input, err := s.Models.SealExecution("trial:"+row.ID, call)
		if err != nil {
			return err
		}
		output, err := s.Models.SealExecution("trial-output:"+row.ID, r.text)
		if err != nil {
			return err
		}
		row.Status = r.state
		return tx.Model(row).Updates(map[string]any{"status": r.state, "encrypted_input": input,
			"encrypted_output": output}).Error
	})
}

func (s *Service) callTrial(ctx context.Context, c trialChat) trialResult {
	snap := c.Snapshot
	ctx, cancel := context.WithTimeout(ctx, time.Duration(snap.Timeout)*time.Second)
	defer cancel()
	r := trialResult{state: "failed"}
	req, err := s.trialRequest(ctx, c)
	if err != nil {
		return r
	}
	r.state = "uncertain"
	response, err := s.sendChat(snap, req)
	if err != nil {
		return r
	}
	defer response.Body.Close()
	rid := response.Header.Get("X-Oneapi-Request-Id")
	gateway := snap.NewAPIReceipts
	account := !gateway && models.UsesAPIMartBilling("openai-compatible", snap.BaseURL)
	if gateway && newapi.ValidRequestID(rid) || account && apimart.ValidChargeID(rid) {
		r.receipt = rid
		r.bill, r.usage = s.modelBill(ctx, snap, rid)
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		if rejectedChatResponse(response.StatusCode) && rid == "" && !snap.NewAPIReceipts {
			r.state = "failed"
		}
		return r
	}
	var data []byte
	if snap.Config.CompatibilityProfile == "gemini-native-v1" {
		data, err = nativeResponseSSE(response.Body)
	} else {
		mapped := mappedChatResponse(response.Body, snap.Config.ResponseMapping)
		data, err = io.ReadAll(io.LimitReader(mapped, mappedChatSize+1))
	}
	if err != nil || len(data) > 8*1024*1024 {
		return r
	}
	usage, err := validateSSE(data)
	if len(usage) > 0 {
		r.usage = usage
	}
	if err != nil {
		return r
	}
	text, ok := trialResultText(data, c.ToolProbe)
	if !ok {
		return r
	}
	if snap.APIKey != "" {
		text = strings.ReplaceAll(text, snap.APIKey, "***")
	}
	for _, v := range snap.Headers {
		if v != "" {
			text = strings.ReplaceAll(text, v, "***")
		}
	}
	r.text, r.state = text, "succeeded"
	return r
}

func trialResultText(data []byte, toolProbe bool) (string, bool) {
	if toolProbe {
		return "工具调用参数校验通过", validTrialToolProbe(data)
	}
	var b strings.Builder
	for _, line := range bytes.Split(data, []byte("\n")) {
		b.WriteString(chunkText(line))
	}
	text := strings.TrimSpace(b.String())
	return text, text != "" && len(text) <= 65536
}

func (s *Service) trialRequest(ctx context.Context, c trialChat) (*http.Request, error) {
	snap := c.Snapshot
	endpoint := strings.TrimRight(snap.BaseURL, "/") + "/chat/completions"
	body := map[string]any{"model": snap.UpstreamModel, "stream": true, snap.Config.MaxTokensField: c.Output,
		"messages": []any{map[string]any{"role": "user", "content": trialContent(c)}}}
	if c.ToolProbe {
		configureTrialTool(body)
	}
	if snap.Config.IncludeUsage {
		body["stream_options"] = map[string]bool{"include_usage": true}
	}
	if snap.Config.ReasoningEffort != "provider-default" {
		body["reasoning_effort"] = snap.Config.ReasoningEffort
		if snap.Config.CompatibilityProfile == "deepseek-chat-v1" {
			body["thinking"] = map[string]string{"type": "enabled"}
		}
	}
	accept := "text/event-stream"
	if snap.Config.CompatibilityProfile == "gemini-native-v1" {
		native, err := nativeChatEndpoint(snap)
		if err != nil || s.Gateway.IsPrivateTarget(snap.BaseURL) {
			return nil, ErrInvalid
		}
		endpoint = native
		parts := []any{map[string]string{"text": c.Prompt}}
		body = map[string]any{"contents": []any{map[string]any{"role": "user", "parts": parts}},
			"generationConfig": map[string]int{"maxOutputTokens": c.Output}}
		accept = "application/json"
	}
	if err := s.validateChatEndpoint(snap, endpoint); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(raw(body)))
	if err != nil {
		return nil, err
	}
	req.GetBody = nil
	snap.bindChatHeaders(req)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", accept)
	return req, nil
}

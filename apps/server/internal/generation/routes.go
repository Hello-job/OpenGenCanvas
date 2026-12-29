package generation

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storefront"
)

// The entire list lives inside the encrypted task runtime. A switch consumes a
// prefix so recovery can never revisit an attempted provider.
type mediaAlternative struct {
	ConnectionID  string
	UpstreamModel string
	Runtime       runtimeSnapshot
}

func (s *Service) freezeAlternatives(tx *gorm.DB, scope, kind string, in Input, primary runtimeSnapshot,
	alternatives []storefront.Execution,
) ([]mediaAlternative, error) {
	// A selected voice or an upstream edit handle belongs to the original provider.
	if in.LegacyBilling || primary.VoiceKey != "" || in.avatar != nil || in.retake != nil {
		return nil, nil
	}
	var result []mediaAlternative
	for _, ex := range alternatives {
		if ex.Protocol == nil || ex.Protocol.VoiceLibrary || ex.Protocol.AudioMode != in.AudioMode {
			continue
		}
		if in.ImageOperation != nil && !slices.Contains(ex.Protocol.ImageOperations, in.ImageOperation.Kind) {
			continue
		}
		prompt, err := canvasImagePrompt(in, kind, ex)
		if err != nil {
			continue
		}
		if err = s.validateReferenceAssets(tx, scope, in, ex); err != nil {
			if errors.Is(err, ErrInvalid) || errors.Is(err, models.ErrInvalid) {
				continue
			}
			return nil, err
		}
		alt := mediaAlternative{ConnectionID: ex.ConnectionID, UpstreamModel: ex.UpstreamModel}
		saved := snapshot(ex.Runtime)
		saved.Policy, saved.Protocol, saved.Route = primary.Policy, ex.Protocol, ex.Route
		saved.ImageOperation = primary.ImageOperation
		saved.Repaint, saved.ImageOutput = primary.Repaint, primary.ImageOutput
		saved.InputBaseURL, saved.ImagePrompt, saved.Emotion = primary.InputBaseURL, prompt, primary.Emotion
		alt.Runtime = saved
		result = append(result, alt)
	}
	return result, nil
}

func mediaAttempt(task Task, route storefront.RouteSelection) models.RouteAttempt {
	model, revision := route.ChannelModelID, route.ChannelRevision
	if model == "" {
		model, revision = task.ModelID, task.TemplateRevision
	}
	return models.RouteAttempt{BusinessID: "media:" + task.ID, Attempt: task.RouteAttempt,
		ChannelModelID: model, ChannelRevision: revision, ConnectionID: task.ConnectionID}
}

// A transport timeout, malformed success, or an unknown adapter error cannot
// establish rejection. Only explicit admission refusals may move to a new line.
func (s *Service) finishSubmissionError(ctx context.Context, task Task, err error) error {
	var failure *apimart.Error
	if !errors.As(err, &failure) || failure.Uncertain {
		return s.finish(ctx, task.ID, "uncertain", errorCode(err))
	}
	switch failure.Code {
	case "upstream_unauthorized", "upstream_insufficient_balance", "upstream_rate_limited",
		"upstream_invalid_input", "outbound_address_blocked", "outbound_dns_failed", "outbound_fake_ip":
		return s.rejectSubmissionReceipt(ctx, task, failure.Code, nil, failure.ReceiptRequestID)
	default:
		return s.finish(ctx, task.ID, "uncertain", failure.Code)
	}
}

func (s *Service) rejectSubmission(ctx context.Context, task Task, reason string, bill *metering.Receipt) error {
	return s.rejectSubmissionReceipt(ctx, task, reason, bill, "")
}

func (s *Service) rejectSubmissionReceipt(
	ctx context.Context, task Task, reason string, bill *metering.Receipt, receiptID string,
) error {
	var saved runtimeSnapshot
	if err := s.Models.OpenExecution(task.ID, task.EncryptedRuntime, &saved); err != nil {
		return err
	}
	return s.changeRouteWithReceipt(ctx, task, saved, reason, bill, false, receiptID)
}

func (s *Service) skipUnavailable(ctx context.Context, task Task, saved runtimeSnapshot) error {
	return s.changeRoute(ctx, task, saved, "channel_circuit_open", nil, true)
}

func (s *Service) changeRoute(ctx context.Context, task Task, saved runtimeSnapshot, reason string,
	bill *metering.Receipt, skipped bool,
) error {
	return s.changeRouteWithReceipt(ctx, task, saved, reason, bill, skipped, "")
}

func (s *Service) changeRouteWithReceipt(ctx context.Context, task Task, saved runtimeSnapshot, reason string,
	bill *metering.Receipt, skipped bool, receiptID string,
) error {
	final, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	retry := false
	err := s.DB.ORM.WithContext(final).Transaction(func(tx *gorm.DB) error {
		var current Task
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, "id=?", task.ID).Error; err != nil {
			return err
		}
		expected := "submitting"
		if skipped {
			expected = "queued"
		}
		if current.Status != expected || current.RouteAttempt != task.RouteAttempt {
			retry = !terminal(current.Status)
			return nil
		}
		var err error
		if bill == nil && current.UpstreamTaskID == "" && len(saved.Alternatives) > 0 {
			retry, err = s.advanceRoute(tx, current, saved.Alternatives, !skipped)
			if err != nil {
				return err
			}
		}
		if skipped {
			if !retry {
				return nil
			}
			attempt := mediaAttempt(current, saved.Route)
			attempt.Status, attempt.Reason = "skipped", reason
			return tx.Create(&attempt).Error
		}
		attempt := mediaAttempt(current, saved.Route)
		err = s.recordRejectionReceipt(tx, attempt, saved.connection(), current.UpstreamModel, reason, receiptID)
		if err != nil {
			return err
		}
		if retry {
			return nil
		}
		return finishLockedTask(tx, current, "failed", reason, "rejected", bill)
	})
	if err != nil {
		return err
	}
	if retry || skipped {
		return river.JobSnooze(time.Second)
	}
	return nil
}

func (s *Service) advanceRoute(
	tx *gorm.DB, task Task, options []mediaAlternative, queueBusy bool,
) (bool, error) {
	ordered, limit, err := availableAlternatives(tx, options, queueBusy)
	if err != nil {
		return false, err
	}
	var params map[string]any
	var refs []string
	if json.Unmarshal([]byte(task.ParametersJSON), &params) != nil ||
		json.Unmarshal([]byte(task.InputAssetsJSON), &refs) != nil {
		return false, ErrInvalid
	}
	for i, next := range ordered[:limit] {
		err := platform.CheckRoute(tx, next.ConnectionID, next.Runtime.Route.ChannelModelID,
			next.Runtime.Policy.Request)
		if errors.Is(err, platform.ErrCircuit) {
			continue
		}
		if err != nil {
			return false, err
		}
		saved := next.Runtime
		_, priceParams := operationProtocol(*saved.Protocol, params, saved.ImageOperation)
		err = credits.SwitchChannelTx(tx, "media:"+task.ID, saved.Route, priceParams, task.Prompt, len(refs))
		if errors.Is(err, credits.ErrConflict) || errors.Is(err, credits.ErrPricing) {
			continue
		}
		if err != nil {
			return false, err
		}
		saved.Alternatives = ordered[i+1:]
		encrypted, err := s.Models.SealExecution(task.ID, saved)
		if err != nil {
			return false, err
		}
		err = tx.Model(&task).Updates(map[string]any{
			"route_attempt": task.RouteAttempt + 1, "connection_id": next.ConnectionID,
			"upstream_model":    next.UpstreamModel,
			"encrypted_runtime": encrypted, "synchronous": saved.Protocol.SynchronousImage(),
			"new_api_receipts": saved.NewAPIReceipts,
			"status":           "queued", "error_code": "", "progress": 0,
		}).Error
		return err == nil, err
	}
	return false, nil
}

func channelModelID(task Task, saved runtimeSnapshot) string {
	if saved.Route.ChannelModelID != "" {
		return saved.Route.ChannelModelID
	}
	return task.ModelID
}

func (s *Service) recordMediaHealth(ctx context.Context, task Task, saved runtimeSnapshot, p platform.RequestPolicy,
	failure error) {
	var status int
	var retryAfter string
	var upstream *apimart.Error
	if errors.As(failure, &upstream) {
		status, retryAfter = upstream.Status, upstream.RetryAfter
		if status == 0 {
			switch upstream.Code {
			case "upstream_unauthorized":
				status = 401
			case "upstream_rate_limited":
				status = 429
			case "upstream_invalid_input":
				status = 400
			}
		}
	}
	platform.ObserveRoute(ctx, s.DB.ORM, task.ConnectionID,
		channelModelID(task, saved), p, status, retryAfter, failure != nil)
}

// For a rejected submission retain a busy backup as a queued destination.
// For an unsent queued job, move only if another route has capacity.
func availableAlternatives(
	tx *gorm.DB, options []mediaAlternative, queueBusy bool,
) ([]mediaAlternative, int, error) {
	var ready, busy []mediaAlternative
	for _, next := range options {
		ok, err := platform.AlternativeAvailable(tx, next.ConnectionID, next.Runtime.connection().ConcurrencyLimit, "")
		if err != nil {
			return nil, 0, err
		}
		if ok {
			ready = append(ready, next)
		} else {
			busy = append(busy, next)
		}
	}
	limit := len(ready)
	if queueBusy {
		limit += len(busy)
	}
	return append(ready, busy...), limit, nil
}

func (s *Service) recordRejectionReceipt(
	tx *gorm.DB, a models.RouteAttempt, conn models.RuntimeConnection, model, reason, requestID string,
) error {
	values := map[string]any{"status": "rejected", "reason": reason}
	canRead := apimart.ValidChargeID(requestID) && models.UsesAPIMartBilling(conn.Provider, conn.BaseURL)
	if conn.NewAPIReceipts {
		canRead = model != "" && newapi.ValidRequestID(requestID)
	}
	if canRead {
		sealed, err := s.Models.SealReceiptRoute(a, conn, model)
		if err != nil {
			return err
		}
		values["upstream_request_id"], values["encrypted_receipt_route"] = requestID, sealed
	}
	return tx.Model(&a).Updates(values).Error
}

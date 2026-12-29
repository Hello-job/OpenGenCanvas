package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storefront"
)

// Stored only inside the run's encrypted snapshot. Never forward the previous channel's headers.
type chatAlternative struct {
	Config                                  *models.ChatConfig `json:",omitempty"`
	Route                                   storefront.RouteSelection
	ConnectionID, BaseURL, APIKey, Provider string
	Headers                                 map[string]string
	Timeout, Concurrency                    int
	Receipts                                bool
}

func freezeChatAlternatives(selected storefront.ChatExecution, script bool) []chatAlternative {
	var out []chatAlternative
	for _, ex := range selected.Alternatives {
		if script && !ex.Config.AllowScript {
			continue
		}
		ex.Config.ReasoningEffort = selected.Config.ReasoningEffort
		out = append(out, chatAlternative{
			Config:       &ex.Config,
			Route:        ex.Route,
			ConnectionID: ex.ConnectionID,
			Provider:     ex.Runtime.Provider,
			BaseURL:      ex.Runtime.BaseURL,
			APIKey:       ex.Runtime.APIKey,
			Headers:      ex.Runtime.Headers,
			Timeout:      ex.Runtime.RequestTimeoutSeconds,
			Concurrency:  ex.Runtime.ConcurrencyLimit,
			Receipts:     ex.Runtime.NewAPIReceipts,
		})
	}
	return out
}

func (a chatAlternative) apply(snap snapshot, remaining []chatAlternative) snapshot {
	if a.Config != nil {
		snap.Config = *a.Config
	}
	snap.Alternatives = remaining
	snap.Route = a.Route
	snap.ConnectionVersion = a.Route.ConnectionVersion
	snap.UpstreamModel = a.Route.UpstreamModel
	snap.Provider = a.Provider
	snap.BaseURL, snap.APIKey, snap.Headers = a.BaseURL, a.APIKey, a.Headers
	snap.Timeout, snap.Concurrency, snap.NewAPIReceipts = a.Timeout, a.Concurrency, a.Receipts
	return snap
}

func chatAttempt(r Run, step Step, snap snapshot, attempt int) models.RouteAttempt {
	if snap.Route.ChannelModelID == "" {
		snap.Route.ChannelModelID, snap.Route.ChannelRevision = r.ModelID, r.ModelRevision
	}
	return models.RouteAttempt{BusinessID: modelBusiness(step), Attempt: attempt,
		ChannelModelID:  snap.Route.ChannelModelID,
		ChannelRevision: snap.Route.ChannelRevision, ConnectionID: r.ConnectionID, Status: "submitting"}
}

func (s *Service) switchFirstChat(ctx context.Context, r *Run, step Step, snap *snapshot, attempt int,
	skipped bool) (bool, error) {
	if step.CallID != "1" || r.ParentRunID != nil {
		return false, nil
	}
	for i, a := range snap.Alternatives {
		next := a.apply(*snap, snap.Alternatives[i+1:])
		if !s.canRetarget(next) {
			continue
		}
		sealed, err := s.Models.SealExecution(r.ID, next)
		if err != nil {
			return false, err
		}
		err = s.commitChatSwitch(ctx, r, step, snap, attempt, a, next, sealed, skipped)
		if errors.Is(err, credits.ErrConflict) || errors.Is(err, credits.ErrPricing) || errors.Is(err,
			platform.ErrCircuit) {
			continue
		}
		if err != nil {
			return false, err
		}
		*snap = next
		r.ConnectionID = a.ConnectionID
		return true, nil
	}
	return false, nil
}

func routedChatRequest(ctx context.Context, runID string, snap *snapshot, url string,
	body map[string]json.RawMessage) (*http.Request, bool, error) {
	var err error
	useResponses := astraTools(*snap, body)
	var payload []byte
	if useResponses {
		url = strings.TrimRight(snap.BaseURL, "/") + "/responses"
		payload, err = astraRequest(*snap, body, runID)
		if err != nil {
			return nil, false, err
		}
	} else {
		payload = raw(body)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(payload))
	if err != nil {
		return nil, false, err
	}
	// Prevent transport-level replay of a billable POST.
	req.GetBody = nil
	snap.bindChatHeaders(req)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	if nativeVideo(*snap) {
		req.Header.Set("Accept", "application/json")
	}
	return req, useResponses, nil
}

func (s *Service) sendRoutedChat(ctx context.Context, r *Run, step Step, snap *snapshot, endpoint string,
	body map[string]json.RawMessage, billing *modelBillingReceipt) (*http.Response, error) {
	first, err := s.admitChat(ctx, r, step, snap)
	if err != nil {
		return nil, err
	}
	if first > 1 {
		body, endpoint, err = s.retargetChat(ctx, *r, *snap, body)
		if err != nil {
			return nil, err
		}
	}
	for attempt := first; ; attempt++ {
		requestCtx := s.Models.TrackUpstreamRequests(ctx, modelBusiness(step), attempt)
		req, useResponses, err := routedChatRequest(requestCtx, r.ID, snap, endpoint, body)
		if err != nil {
			return nil, err
		}
		if err = s.advanceModelBilling(ctx, *r, step, "sent", "", nil, nil); err != nil {
			return nil, err
		}
		billing.outcome = "uncertain"
		response, err := s.sendChat(*snap, req)
		s.recordChatHealth(ctx, *r, *snap, response, err)
		if err != nil {
			return nil, errors.New("agent_upstream_unknown")
		}
		if useResponses && response.StatusCode == http.StatusOK {
			response.Body = newAstraStream(response.Body)
		}
		if !rejectedChatResponse(response.StatusCode) || snap.NewAPIReceipts ||
			response.Header.Get("X-Oneapi-Request-Id") != "" || len(snap.Alternatives) == 0 {
			return response, nil
		}
		changed, e := s.switchFirstChat(ctx, r, step, snap, attempt, false)
		if e != nil {
			response.Body.Close()
			return nil, e
		}
		if !changed {
			return response, nil
		}
		response.Body.Close()
		body, endpoint, err = s.retargetChat(ctx, *r, *snap, body)
		if err != nil {
			return nil, err
		}
		billing.outcome = "failed"
	}
}

func (s *Service) commitChatSwitch(ctx context.Context, r *Run, step Step, snap *snapshot, attempt int,
	a chatAlternative, next snapshot, sealed []byte, skipped bool) error {
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		current, e := lockRun(tx, r.ID)
		if e != nil {
			return e
		}
		if !active(current) || current.StopRequested || current.ConnectionID != r.ConnectionID {
			return ErrConflict
		}
		ok, err := platform.AlternativeAvailable(tx, a.ConnectionID, a.Concurrency, r.ID)
		if err != nil {
			return err
		}
		if !ok {
			return platform.ErrCircuit
		}
		if e = platform.CheckRoute(tx, a.ConnectionID, a.Route.ChannelModelID, runPolicy(next).Request); e != nil {
			return e
		}
		for _, business := range []string{"run:" + r.ID, modelBusiness(step)} {
			if e = credits.SwitchChannelTx(tx, business, a.Route, nil, "", 0); e != nil {
				return e
			}
		}
		previous := chatAttempt(*r, step, *snap, attempt)
		status, reason := "rejected", "upstream_rejected"
		if skipped {
			status, reason = "skipped", "circuit_open"
		}
		if e = tx.Model(&previous).Updates(map[string]any{"status": status, "reason": reason}).Error; e != nil {
			return e
		}
		current.ConnectionID = a.ConnectionID
		record := chatAttempt(current, step, next, attempt+1)
		if e = tx.Create(&record).Error; e != nil {
			return e
		}
		return tx.Model(&current).Updates(map[string]any{"connection_id": a.ConnectionID,
			"encrypted_snapshot": sealed}).Error
	})
}

func chatModelID(r Run, snap snapshot) string {
	if snap.Route.ChannelModelID != "" {
		return snap.Route.ChannelModelID
	}
	return r.ModelID
}

func (s *Service) recordChatHealth(ctx context.Context, r Run, snap snapshot, resp *http.Response, err error) {
	var status int
	var delay string
	if resp != nil {
		status = resp.StatusCode
		delay = resp.Header.Get("Retry-After")
	}
	platform.ObserveRoute(ctx, s.DB.ORM, r.ConnectionID, chatModelID(r, snap),
		runPolicy(snap).Request, status, delay, err != nil || status >= 500)
}

func (s *Service) admitChat(ctx context.Context, r *Run, step Step, snap *snapshot) (int, error) {
	err := platform.CheckRoute(s.DB.ORM.WithContext(ctx), r.ConnectionID,
		chatModelID(*r, *snap), runPolicy(*snap).Request)
	if !errors.Is(err, platform.ErrCircuit) {
		return 1, err
	}
	changed, e := s.switchFirstChat(ctx, r, step, snap, 1, true)
	if e != nil {
		return 0, e
	}
	if !changed {
		return 0, err
	}
	return 2, nil
}

func (snap snapshot) bindChatHeaders(req *http.Request) {
	for name, value := range snap.Headers {
		req.Header.Set(name, value)
	}
	if snap.Provider == "gemini" && snap.Config.CompatibilityProfile == "gemini-native-v1" {
		req.Header.Del("Authorization")
		req.Header.Set("X-Goog-Api-Key", snap.APIKey)
		return
	}
	req.Header.Set("Authorization", "Bearer "+snap.APIKey)
}

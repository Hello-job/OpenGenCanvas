package agent

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/outbound"
)

func (s *Service) validateChatEndpoint(snap snapshot, endpoint string) error {
	if s.Gateway.IsPrivateTarget(snap.BaseURL) {
		if _, e := s.Gateway.Bound(snap.BaseURL, snap.APIKey, snap.Headers); e != nil || nativeVideo(snap) {
			return errors.New("agent_gateway_unavailable")
		}
		return nil
	}
	_, err := outbound.ValidateURL(endpoint)
	return err
}

func rejectedChatResponse(status int) bool {
	switch status {
	case 400, 401, 402, 403, 404, 422, 429:
		return true
	default:
		return false
	}
}

func (s *Service) sendChat(snap snapshot, req *http.Request) (*http.Response, error) {
	if s.Gateway.IsPrivateTarget(snap.BaseURL) {
		client, err := s.Gateway.Bound(snap.BaseURL, snap.APIKey, snap.Headers)
		if err != nil {
			return nil, err
		}
		return outbound.DoRecorded(req, "submit", client.Chat)
	}
	return outbound.DoRecorded(req, "submit", s.Client.Do)
}

func (s *Service) modelBill(ctx context.Context, snap snapshot, id string) (*metering.Receipt, json.RawMessage) {
	if !snap.NewAPIReceipts {
		return s.readChatBill(ctx, snap.BaseURL, snap.APIKey, snap.Headers, id)
	}
	client, err := s.Gateway.Bound(snap.BaseURL, snap.APIKey, snap.Headers)
	if err != nil {
		return nil, nil
	}
	log, err := client.Consumption(context.WithoutCancel(ctx), id, snap.UpstreamModel)
	if err != nil {
		return nil, nil
	}
	return log.Receipt(), nil
}

func (s *Service) saveGatewayRequestID(
	ctx context.Context, r Run, snap snapshot, step Step, response *http.Response,
) (string, error) {
	id := response.Header.Get("X-Oneapi-Request-Id")
	gateway := snap.NewAPIReceipts
	account := !gateway && models.UsesAPIMartBilling("openai-compatible", snap.BaseURL)
	if gateway && newapi.ValidRequestID(id) || account && apimart.ValidChargeID(id) {
		err := s.DB.ORM.WithContext(context.WithoutCancel(ctx)).Model(&models.RouteAttempt{}).
			Where("business_id=? AND connection_id=? AND status='submitting'", modelBusiness(step), r.ConnectionID).
			Update("upstream_request_id", id).Error
		if err != nil {
			return "", err
		}
	}
	if !gateway {
		return id, nil
	}
	if !newapi.ValidRequestID(id) {
		return "", nil
	}
	err := s.DB.ORM.WithContext(context.WithoutCancel(ctx)).Model(&step).Updates(map[string]any{
		"gateway_request_id": id, "receipt_connection_id": r.ConnectionID,
	}).Error
	if err != nil {
		return "", err
	}
	return id, nil
}

// Recover charges after a delayed consumption log. A successful model response and
// the original, unique request ID are required. No generation request is retried.
func (s *Service) RefreshGatewayReceipts(ctx context.Context) error {

	query := s.DB.ORM.WithContext(ctx).Table("agent_steps AS st").
		Joins("JOIN credit_execution_charges AS c ON " +
			"c.business_id = 'model:' || st.run_id::text || ':' || st.id::text").
		Where("st.gateway_request_id IS NOT NULL AND c.state IN ('uncertain','settled')").
		Where("c.upstream_state='succeeded'").
		Where("c.supplier_bill IS NULL").
		Joins("JOIN agent_runs r ON r.id=st.run_id AND r.connection_id=st.receipt_connection_id")
	var steps []Step
	if err := query.Select("st.*").Scan(&steps).Error; err != nil {
		return err
	}
	var failures error
	window := newapi.ReceiptWindow{}
	for _, step := range steps {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var run Run
		err := s.DB.ORM.WithContext(ctx).First(&run, "id=?", step.RunID).Error
		if err != nil {
			failures = errors.Join(failures, err)
			continue
		}
		var snap snapshot
		if err := s.Models.OpenExecution(run.ID, run.EncryptedSnapshot, &snap); err != nil {
			failures = errors.Join(failures, err)
			continue
		}
		client, err := s.Gateway.Bound(snap.BaseURL, snap.APIKey, snap.Headers)
		if err != nil {
			continue
		}
		log, err := window.Lookup(ctx, client, *step.GatewayRequestID, snap.UpstreamModel)
		if err != nil || log == nil {
			continue
		}
		if err := s.advanceModelBilling(ctx, run, step, "settled", "", step.Usage, log.Receipt()); err != nil {
			failures = errors.Join(failures, err)
		}
	}
	return failures
}

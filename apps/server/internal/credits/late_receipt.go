package credits

import (
	"encoding/json"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
)

// Cost imports cannot call this path. Only the provider log reader can supply
// a matching, unique consumption entry. Never infer rejection from a missing log.
func ApplyProviderLogTx(tx *gorm.DB, business, request string, bill *metering.Receipt, usage json.RawMessage) error {
	if bill == nil || bill.Source != "apimart_request_log" || request == "" || bill.RequestID != request {
		return ErrInvalid
	}
	// Multiple local orders referencing the same provider ID cannot share proof.
	var unique bool
	err := tx.Raw(`SELECT EXISTS (
 SELECT FROM model_route_attempts a JOIN credit_execution_charges c ON c.business_id=a.business_id
 WHERE a.business_id=? AND a.attempt=c.route_attempt+1 AND a.upstream_request_id=?
 AND NOT EXISTS (SELECT FROM model_route_attempts b WHERE b.connection_id=a.connection_id
 AND b.upstream_request_id=a.upstream_request_id AND (b.business_id,b.attempt)<>(a.business_id,a.attempt)))`,
		business, request).Scan(&unique).Error
	if err != nil || !unique {
		return err
	}
	if err := RecordSupplierBillTx(tx, business, bill); err != nil {
		return err
	}
	c, err := lockedExecution(tx, business)
	if err != nil {
		return err
	}
	usageConflict, err := appendLogUsage(tx, &c, usage)
	if err != nil || usageConflict {
		return err
	}
	if c.State != "uncertain" || c.SupplierBillJSON == nil {
		return nil
	}
	var original metering.Receipt
	if err := json.Unmarshal([]byte(*c.SupplierBillJSON), &original); err != nil {
		return err
	}
	matches := original == *bill
	if !matches && !(c.UpstreamState == "failed" && original.Source == "apimart_task_status" &&
		confirmedZero(&original) && confirmedZero(bill)) {
		return nil
	}
	// Exclude only this exact provider observation. Other evidence requires manual review.
	var evidence int64
	if err := tx.Model(&CostEvidence{}).Where("charge_id=? AND attempt=?", c.ID, c.RouteAttempt+1).
		Where("confirmed OR evidence<>?", billEvidence(bill)).Count(&evidence).Error; err != nil {
		return err
	}
	if evidence != 0 {
		return nil
	}
	if c.UpstreamState == "failed" {
		return releaseConfirmedFailure(tx, c, bill)
	}
	if c.UpstreamState != "succeeded" || c.PricingStatus != "metered" {
		return nil
	}
	if err = AdvanceExecutionTx(tx, business, "settled", "verified_provider_log", nil); err != nil {
		return err
	}
	if c.Kind == "agent_model" && c.ParentBusinessID != nil {
		return RefreshUncertainBudgetTx(tx, *c.ParentBusinessID)
	}
	return nil
}
func confirmedZero(b *metering.Receipt) bool {
	usd, units := gateway.CostValue(b.Amount), gateway.CostValue(b.Credits)
	return b.Currency == "USD" && usd != nil && units != nil && usd.Sign() == 0 && units.Sign() == 0
}

func releaseConfirmedFailure(tx *gorm.DB, c ExecutionCharge, bill *metering.Receipt) error {
	if !confirmedZero(bill) {
		return nil
	}
	return releaseVerifiedFailure(tx, c)
}

func releaseVerifiedFailure(tx *gorm.DB, c ExecutionCharge) error {
	if c.Reason == "upstream_input_billed" {
		return nil
	}
	var conflicts int64
	if err := tx.Model(&ExecutionEvent{}).Where("charge_id=? AND event_key=?", c.ID, "input_charge_observed").
		Count(&conflicts).Error; err != nil {
		return err
	}
	if conflicts != 0 {
		return nil
	}
	zero := int64(0)
	c.State, c.Consumed, c.Reason = "released", &zero, "verified_no_charge"
	err := updateExecution(tx, &c, "provider_zero_charge", c.Reason, "", "", map[string]any{
		"state": c.State, "consumed": zero, "reason": c.Reason})
	if err == nil && c.Kind == "agent_model" && c.ParentBusinessID != nil {
		return RefreshUncertainBudgetTx(tx, *c.ParentBusinessID)
	}
	return err
}

var logUsageFields = [][]string{
	{"prompt_tokens", "input_tokens"}, {"completion_tokens", "output_tokens"},
	{"cached_tokens"}, {"total_tokens"},
}

func mergeLogUsage(current, receipt json.RawMessage) (json.RawMessage, bool) {
	var existing, incoming map[string]int64
	currentData := SanitizeUsage(current)
	var fields map[string]json.RawMessage
	_ = json.Unmarshal(currentData, &fields)
	meters := fields["_meters"]
	delete(fields, "_meters")
	currentData, _ = json.Marshal(fields)
	_ = json.Unmarshal(currentData, &existing)
	_ = json.Unmarshal(SanitizeUsage(receipt), &incoming)
	if existing == nil {
		existing = map[string]int64{}
	}
	changed := false
	for _, aliases := range logUsageFields {
		n := counter(incoming, aliases...)
		old := counter(existing, aliases...)
		// Inconsistent overlapping counters cannot prove the amount billed.
		if !consistentCounter(incoming, aliases) || old != nil && n != nil && *old != *n {
			return nil, true
		}
		if n != nil && old == nil {
			existing[aliases[0]], changed = *n, true
		}
	}
	if !changed {
		return nil, false
	}
	for k, n := range existing {
		fields[k], _ = json.Marshal(n)
	}
	if meters != nil {
		fields["_meters"] = meters
	}
	clean, _ := json.Marshal(fields)
	return clean, false
}

func consistentCounter(counters map[string]int64, keys []string) bool {
	if len(keys) < 2 {
		return true
	}
	a, aOK := counters[keys[0]]
	b, bOK := counters[keys[1]]
	return !aOK || !bOK || a == b
}

func appendLogUsage(tx *gorm.DB, c *ExecutionCharge, usage json.RawMessage) (bool, error) {
	clean, conflict := mergeLogUsage(c.Usage, usage)
	if conflict {
		key := "provider_usage_conflict:" + digest(SanitizeUsage(usage))
		var seen int64
		err := tx.Model(&ExecutionEvent{}).Where("charge_id=? AND event_key=?", c.ID, key).Count(&seen).Error
		if err == nil && seen == 0 {
			err = updateExecution(tx, c, key, "provider_usage_conflict", "", "", map[string]any{})
		}
		return true, err
	}
	if len(clean) == 0 {
		return false, nil
	}
	return false, updateExecution(tx, c, "provider_log_usage:"+digest(clean),
		"verified_provider_log", "", "", map[string]any{"usage": clean})
}

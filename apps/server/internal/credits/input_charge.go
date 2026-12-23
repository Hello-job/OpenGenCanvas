package credits

import (
	"encoding/json"
	"gorm.io/gorm"
)

// A terminal provider failure is evidence about execution only. Keep the hold
// until the supplier's liability has been reconciled.
func ObserveProviderFailureTx(tx *gorm.DB, business, reason string, usage json.RawMessage, billed bool) error {
	c, err := lockedExecution(tx, business)
	if err != nil {
		return err
	}
	if c.Mode == "legacy_exempt" || c.State == "settled" || c.State == "released" || c.UpstreamState == "failed" {
		return nil
	}
	if c.UpstreamState == "not_sent" || c.UpstreamState == "succeeded" {
		return ErrInvalid
	}
	key := "provider_failure"
	if billed {
		key = "input_charge_observed"
		reason = "upstream_input_billed"
	}
	values := map[string]any{"upstream_state": "failed", "consumed": nil, "reason": reason}
	if c.State != "uncertain" {
		values["state"] = "uncertain"
	}
	c.State, c.UpstreamState, c.Consumed, c.Reason = "uncertain", "failed", nil, reason
	if clean := SanitizeUsage(usage); len(clean) > 0 && string(clean) != "{}" {
		values["usage"] = clean
	}
	return updateExecution(tx, &c, key, reason, c.ActorID, "", values)
}

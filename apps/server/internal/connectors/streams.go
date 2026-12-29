package connectors

import (
	"context"

	"opengencanvas.local/server/internal/agent"
)

// TextStream resolves the same authorization-bound run as get_agent_run and
// applies its text budget across reconnects, including text sent before after.
func (d *Delegator) TextStream(ctx context.Context, g Grant, requestID string, after int64) (string, int, error) {
	id, e := d.ownedRunID(ctx, g, requestID, true)
	if e != nil {
		return "", 0, e
	}
	if after == 0 {
		return id, RunTextLimit, nil
	}
	var sent int64
	e = d.OAuth.DB.ORM.WithContext(ctx).Model(&agent.Event{}).
		Select("COALESCE(sum(octet_length(payload->>'textDelta')), 0)").
		Where("run_id = ? AND sequence <= ? AND type = ?", id, after, "message_delta").Scan(&sent).Error
	return id, int(max(0, RunTextLimit-sent)), e
}

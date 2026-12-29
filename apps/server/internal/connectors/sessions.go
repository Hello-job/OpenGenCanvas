package connectors

import (
	"context"

	"opengencanvas.local/server/internal/agent"
)

type SessionSummary struct {
	CanvasID *string `json:"canvasId"`
	ID       string  `json:"id"`
	Title    string  `json:"title"`
	Revision int64   `json:"revision"`
	ModelID  string  `json:"modelId"`
}

func (d *Delegator) Sessions(ctx context.Context, g Grant, after string) ([]SessionSummary, error) {
	if after != "" && !validUUID(after) {
		return nil, ErrInvalid
	}
	rows := []SessionSummary{}
	q := d.OAuth.DB.ORM.WithContext(ctx).
		Table("agent_sessions a").
		Select("a.id,a.title,a.revision,a.model_id,"+
			"NULLIF(a.media_options->'context'->>'canvasId', '') AS canvas_id").
		Joins("JOIN agent_external_sessions e ON e.session_id = a.id").
		Where("e.grant_id = ? AND a.user_id = ?", g.ID, g.UserID)
	if after != "" {
		q = q.Where("a.id > ?", after)
	}
	e := q.Order("a.id").Limit(50).Find(&rows).Error
	return rows, e
}

func (d *Delegator) Artifact(ctx context.Context, g Grant, id string) (agent.Artifact, error) {
	a, e := d.Agent.Artifact(ctx, g.UserID, id)
	if e != nil {
		return a, e
	}
	if e := sessionOwned(d.OAuth.DB.ORM.WithContext(ctx), g, a.SessionID); e != nil {
		return agent.Artifact{}, e
	}
	return a, nil
}

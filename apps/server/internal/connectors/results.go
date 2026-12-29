package connectors

import (
	"context"
	"encoding/json"
	"unicode/utf8"

	"opengencanvas.local/server/internal/agent"
)

const RunTextLimit = 64 * 1024

type RunResult struct {
	CanvasID         *string             `json:"canvasId"`
	Media            []MediaResult       `json:"media"`
	Run              agent.Run           `json:"run"`
	SessionRevision  int64               `json:"sessionRevision"`
	Text             []string            `json:"text"`
	Interactions     []agent.Interaction `json:"interactions"`
	Artifacts        []ArtifactSummary   `json:"artifacts"`
	OpenURL          string              `json:"openUrl"`
	RequiresOpenPage bool                `json:"requiresOpenPage"`
	PollAfterSeconds int                 `json:"pollAfterSeconds"`
	TextTruncated    bool                `json:"textTruncated"`
}

type MediaResult struct {
	RequestID string  `json:"requestId"`
	Kind      string  `json:"kind"`
	Status    string  `json:"status"`
	TaskID    *string `json:"taskId"`
	CanvasID  *string `json:"canvasId"`
	NodeID    *string `json:"nodeId"`
	AssetID   string  `json:"assetId"`
	Saved     bool    `json:"saved"`
}

type ArtifactSummary struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

func (d *Delegator) ownedRunID(ctx context.Context, g Grant, id string, byRequest bool) (string, error) {
	if !validUUID(id) {
		return "", ErrInvalid
	}
	q := d.OAuth.DB.ORM.WithContext(ctx)
	if byRequest {
		var r agent.Run
		if e := q.First(&r, "user_id = ? AND request_id = ?", g.UserID, id).Error; e != nil {
			return "", lookup(e)
		}
		id = r.ID
	}
	if e := runOwned(q, g, id); e != nil {
		return "", e
	}
	return id, nil
}

func (d *Delegator) Result(ctx context.Context, g Grant, id string, byRequest bool) (RunResult, error) {
	id, e := d.ownedRunID(ctx, g, id, byRequest)
	if e != nil {
		return RunResult{}, e
	}
	detail, e := d.Agent.Run(ctx, g.UserID, id, false)
	if e != nil {
		return RunResult{}, e
	}
	out := RunResult{
		Run:              detail.Run,
		Text:             []string{},
		Interactions:     detail.Interactions,
		Artifacts:        []ArtifactSummary{},
		Media:            []MediaResult{},
		PollAfterSeconds: 3,
	}
	var session agent.Session
	q := d.OAuth.DB.ORM.WithContext(ctx)
	if e = q.First(&session, "id = ?", detail.Run.SessionID).Error; e != nil {
		return out, e
	}
	out.SessionRevision = session.Revision
	out.OpenURL = d.OAuth.PublicURL + "/agent?session=" + session.ID
	if target := detail.Run.MediaOptions.Context; target != nil {
		out.CanvasID = &target.CanvasID
		out.OpenURL = d.OAuth.PublicURL + "/canvas/" + target.CanvasID + "?agentSession=" + session.ID
	}
	remaining := RunTextLimit
	for _, m := range detail.Messages {
		if m.Role != "assistant" {
			continue
		}
		if e := appendAssistantText(&out, m.Content, &remaining); e != nil {
			return out, e
		}
	}
	for _, step := range detail.Steps {
		if step.Kind == "model" && step.Status != "completed" && step.PreviewText != "" && remaining > 0 {
			text := step.PreviewText
			if len(text) <= remaining {
				out.Text = append(out.Text, text)
				remaining -= len(text)
			} else {
				out.TextTruncated = true
			}
		}
	}
	e = q.Model(&agent.Artifact{}).
		Select("id,title").
		Where("run_id = ?", id).
		Order("created_at,id").
		Find(&out.Artifacts).Error
	if e != nil {
		return out, e
	}
	out.RequiresOpenPage = detail.Run.ExecutionSource != "connector" &&
		(detail.Run.Status == "waiting_approval" ||
			(out.CanvasID != nil && detail.Run.Status == "waiting_external"))
	media, e := d.Agent.MediaRequests(ctx, g.UserID, detail.Run.SessionID)
	if e != nil {
		return out, e
	}
	for _, req := range media {
		if req.RunID != detail.Run.ID {
			continue
		}
		item := MediaResult{
			RequestID: req.ID,
			Kind:      req.Kind,
			Status:    req.Status,
			TaskID:    req.GenerationTaskID,
			CanvasID:  req.CanvasID,
			NodeID:    req.CanvasNodeID,
		}
		if req.Generation != nil {
			item.Status = req.Generation.Status
			if req.Generation.Result != nil {
				item.AssetID = req.Generation.Result.ID
				item.Saved = req.Generation.Status == "succeeded" &&
					(req.CanvasID == nil || req.CanvasResultState == "saved")
			}
		}
		out.Media = append(out.Media, item)
	}
	return out, nil
}

func appendAssistantText(out *RunResult, content json.RawMessage, remaining *int) error {
	var msg struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
	}
	if e := json.Unmarshal(content, &msg); e != nil {
		return e
	}
	for _, block := range msg.Content {
		if block.Type != "text" || block.Text == "" {
			continue
		}
		text := RunTextPrefix(block.Text, *remaining)
		out.TextTruncated = out.TextTruncated || len(text) != len(block.Text)
		if *remaining > 0 {
			out.Text = append(out.Text, text)
			*remaining -= len(text)
		}
	}
	return nil
}

func RunTextPrefix(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	for limit > 0 && !utf8.RuneStart(text[limit]) {
		limit--
	}
	return text[:limit]
}

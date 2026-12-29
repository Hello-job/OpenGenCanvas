package connectors

import (
	"context"
	"database/sql"
	"errors"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
)

type ExternalSession struct {
	SessionID string `gorm:"primaryKey"`
	GrantID   string
}

func (ExternalSession) TableName() string { return "agent_external_sessions" }

type Delegator struct {
	OAuth *Service
	Agent *agent.Service
}

// Mutations share the authorization lock with revocation and the business transaction.
// The nested Agent transaction is a GORM savepoint on the SAME database/sql transaction,
// so session ownership and River jobs cannot commit independently.
func (d *Delegator) mutate(ctx context.Context, grant Grant, fn func(*gorm.DB, *agent.Service, Grant) error) error {
	return d.OAuth.DB.Transaction(ctx, func(tx *gorm.DB, _ *sql.Tx) error {
		if e := activeUser(tx, grant.UserID, true); e != nil {
			return e
		}
		current, e := liveGrant(tx, grant.ID, grant.ClientID)
		if e != nil {
			return e
		}
		if !current.CanRun() {
			return ErrReadOnly
		}
		service := *d.Agent
		service.DB = &database.DB{ORM: tx}
		return fn(tx, &service, current)
	})
}

func sessionOwned(tx *gorm.DB, grant Grant, sid string) error {
	var n int64
	if e := tx.Model(&ExternalSession{}).Where("session_id = ? AND grant_id = ?", sid, grant.ID).Count(&n).Error; e != nil {
		return e
	}
	if n != 1 {
		return ErrNotFound
	}
	return nil
}

func runOwned(tx *gorm.DB, grant Grant, rid string) error {
	var n int64
	e := tx.Table("agent_runs r").
		Joins("JOIN agent_external_sessions s ON s.session_id = r.session_id").
		Where("r.id = ? AND r.user_id = ? AND s.grant_id = ?", rid, grant.UserID, grant.ID).
		Count(&n).Error
	if e != nil {
		return e
	}
	if n != 1 {
		return ErrNotFound
	}
	return nil
}

type StartInput struct {
	CanvasID         *string               `json:"canvasId,omitempty" jsonschema:"Target canvas ID from list_canvases. Account grants may choose any owned canvas on each turn. Omit to inherit this session's target (new sessions default to standalone); use an empty string for standalone. Accepted runs freeze their target."`
	RequestID        string                `json:"requestId" jsonschema:"Required UUID idempotency key. Reuse the identical key and input after a lost response; never create a new key to retry an uncertain execution."`
	Text             string                `json:"text"`
	ModelID          string                `json:"modelId"`
	ModelRevision    string                `json:"modelRevision"`
	SessionID        string                `json:"sessionId,omitempty"`
	ExpectedRevision int64                 `json:"expectedRevision"`
	SkillID          string                `json:"skillId,omitempty"`
	SkillRevision    string                `json:"skillRevision,omitempty"`
	SelectedNodeIDs  []string              `json:"selectedNodeIds,omitempty"`
	Image            *agent.MediaSelection `json:"image,omitempty"`
	Video            *agent.MediaSelection `json:"video,omitempty"`
}

func (d *Delegator) Start(ctx context.Context, g Grant, in StartInput) (agent.Run, error) {
	if !validUUID(in.RequestID) || !validUUID(in.ModelID) || (in.SessionID != "" && !validUUID(in.SessionID)) {
		return agent.Run{}, ErrInvalid
	}
	var result agent.Run
	e := d.mutate(ctx, g, func(tx *gorm.DB, s *agent.Service, g Grant) error {
		if !g.AutomaticExecution {
			return ErrReauthorize
		}
		if e := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 81))", g.UserID).Error; e != nil {
			return e
		}
		var existing agent.Run
		e := tx.First(&existing, "user_id = ? AND request_id = ?", g.UserID, in.RequestID).Error
		if e == nil {
			if e = runOwned(tx, g, existing.ID); e != nil {
				return e
			}
		} else if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		if in.SessionID != "" {
			if e := sessionOwned(tx, g, in.SessionID); e != nil {
				return e
			}
		}
		requested := in.CanvasID
		if requested == nil && g.AccountAccess && (existing.ID != "" || in.SessionID != "") {
			// Replay resolves omitted targets from the accepted run, even after
			// later turns have switched this session to a different canvas.
			previous := existing.MediaOptions
			if existing.ID == "" {
				var session agent.Session
				if e := tx.First(&session, "id = ? AND user_id = ?", in.SessionID, g.UserID).Error; e != nil {
					return lookup(e)
				}
				previous = session.MediaOptions
			}
			if previous.Context != nil {
				requested = &previous.Context.CanvasID
			}
		}
		canvasID, e := g.TargetCanvas(requested)
		if e != nil {
			return e
		}
		input := agent.Input{
			RequestID:        in.RequestID,
			Text:             in.Text,
			ModelID:          in.ModelID,
			ModelRevision:    in.ModelRevision,
			SessionID:        in.SessionID,
			ExpectedRevision: in.ExpectedRevision,
			SkillID:          in.SkillID,
			SkillRevision:    in.SkillRevision,
		}
		input.ExternalExecution = true
		options := &agent.MediaOptions{PermissionMode: "automatic", Image: in.Image, Video: in.Video}
		if canvasID != "" {
			options.Context = &canvas.AgentContext{CanvasID: canvasID, SelectedNodeIDs: in.SelectedNodeIDs}
		} else if len(in.SelectedNodeIDs) > 0 {
			return ErrInvalid
		}
		input.MediaOptions = options
		result, e = s.Accept(ctx, g.UserID, input)
		if e != nil {
			return e
		}
		var link ExternalSession
		e = tx.First(&link, "session_id = ?", result.SessionID).Error
		if errors.Is(e, gorm.ErrRecordNotFound) {
			return tx.Create(&ExternalSession{SessionID: result.SessionID, GrantID: g.ID}).Error
		}
		if e != nil {
			return e
		}
		if link.GrantID != g.ID {
			return ErrNotFound
		}
		return nil
	})
	return result, e
}

func (d *Delegator) Stop(ctx context.Context, g Grant, id string) (agent.Run, error) {
	if !validUUID(id) {
		return agent.Run{}, ErrInvalid
	}
	var out agent.Run
	e := d.mutate(ctx, g, func(tx *gorm.DB, s *agent.Service, g Grant) error {
		if e := runOwned(tx, g, id); e != nil {
			return e
		}
		var e error
		out, e = s.Stop(ctx, g.UserID, id)
		return e
	})
	return out, e
}

func (d *Delegator) Answer(ctx context.Context, g Grant, id string, in agent.InteractionResponse) (agent.Interaction, error) {
	if !validUUID(id) {
		return agent.Interaction{}, ErrInvalid
	}
	var out agent.Interaction
	e := d.mutate(ctx, g, func(tx *gorm.DB, s *agent.Service, g Grant) error {
		var interaction agent.Interaction
		if e := tx.First(&interaction, "id = ? AND user_id = ?", id, g.UserID).Error; e != nil {
			return lookup(e)
		}
		if e := runOwned(tx, g, interaction.RunID); e != nil {
			return e
		}
		var e error
		out, e = s.AnswerInteraction(ctx, g.UserID, id, in)
		return e
	})
	return out, e
}

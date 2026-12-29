package agent

import (
	"context"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/canvas"
)

func sessionCanvasID(session Session) string {
	if session.CanvasID != nil {
		return *session.CanvasID
	}
	return ""
}

func bindSessionCanvas(tx *gorm.DB, user string, session *Session, options MediaOptions, created bool) error {
	canvasID := runCanvasID(Run{MediaOptions: options})
	if !created && (session.ScopeConflict || sessionCanvasID(*session) != canvasID) {
		return ErrCanvasScope
	}
	if canvasID != "" {
		// Also validates the older mediaOptions.canvas input, even with no selected models.
		if err := canvas.New(tx).PersonalContext(tx, user, canvasID); err != nil {
			return err
		}
		if created {
			session.CanvasID = &canvasID
		}
	}
	return nil
}

func (s *Service) Sessions(ctx context.Context, user, after, canvasID string) ([]Session, error) {
	if (after != "" && !validID(after)) || (canvasID != "" && !validID(canvasID)) {
		return nil, ErrInvalid
	}
	db := s.DB.ORM.WithContext(ctx)
	if canvasID != "" {
		if err := canvas.New(db).PersonalContext(db, user, canvasID); err != nil {
			return nil, err
		}
	}
	rows := []Session{}
	q := db.Where("user_id = ? AND studio_project_id IS NULL", user).
		Where("director_canvas_id IS NULL AND NOT scope_conflict AND NOT internal")
	if canvasID == "" {
		q = q.Where("canvas_id IS NULL")
	} else {
		q = q.Where("canvas_id = ?", canvasID)
	}
	if after != "" {
		q = q.Where("id > ?", after)
	}
	err := q.Order("id").Limit(50).Find(&rows).Error
	return rows, err
}

// CheckSessionScope is the HTTP read/action boundary. Omitting canvasId selects
// standalone scope, never an account-wide wildcard. Internal workers use their frozen run.
func (s *Service) CheckSessionScope(ctx context.Context, user, sid, canvasID string, write bool) error {
	if !validID(sid) || (canvasID != "" && !validID(canvasID)) {
		return ErrNotFound
	}
	db := s.DB.ORM.WithContext(ctx)
	var session Session
	if err := db.First(&session, "id = ? AND user_id = ?", sid, user).Error; err != nil {
		return lookup(err)
	}
	if session.VideoReverseAssetID != nil || sessionCanvasID(session) != canvasID ||
		(session.ScopeConflict && (write || canvasID != "")) {
		return ErrNotFound
	}
	if canvasID != "" {
		return canvas.New(db).PersonalContext(db, user, canvasID)
	}
	return nil
}

// Resolve IDs through their owning session before exposing any subordinate data or actions.
func (s *Service) CheckResourceScope(ctx context.Context, user, kind, resourceID, canvasID string, write bool) error {
	if !validID(resourceID) {
		return ErrNotFound
	}
	if kind == "sessions" {
		return s.CheckSessionScope(ctx, user, resourceID, canvasID, write)
	}
	tables := map[string]string{
		"runs": "agent_runs", "requests": "agent_runs", "artifacts": "agent_artifacts",
		"interactions": "agent_interactions", "media": "agent_media_requests",
		"canvas-operations": "agent_canvas_operations",
	}
	table, ok := tables[kind]
	if !ok {
		return ErrInvalid
	}
	query := s.DB.ORM.WithContext(ctx).Table(table).Select("session_id")
	if kind == "requests" {
		query = query.Where("request_id = ? AND user_id = ?", resourceID, user)
	} else {
		query = query.Where("id = ?", resourceID)
	}
	var row struct{ SessionID string }
	if err := query.Take(&row).Error; err != nil {
		return lookup(err)
	}
	return s.CheckSessionScope(ctx, user, row.SessionID, canvasID, write)
}

func continuationSession(tx *gorm.DB, user string, in Input) (Session, error) {
	var session Session
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		First(&session, "id = ? AND user_id = ?", in.SessionID, user).Error
	if err != nil {
		return session, lookup(err)
	}
	if session.Internal || session.DirectorCanvasID != nil || session.StudioProjectID != nil {
		return session, ErrInvalid
	}
	if session.Revision != in.ExpectedRevision || session.ModelID != in.ModelID || session.Revision >= 100 {
		return session, ErrConflict
	}
	var count int64
	err = tx.Model(&Run{}).Where("session_id = ?", session.ID).
		Where("status IN ?", []string{"queued", "running", "waiting_input", "waiting_approval", "waiting_external"}).
		Count(&count).Error
	if err != nil {
		return session, err
	}
	if count > 0 {
		return session, ErrBusy
	}
	return session, nil
}

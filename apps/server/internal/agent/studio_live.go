package agent

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"regexp"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/studio"
)

// Context is an observation from the editor, never an authorization or a writable document.
type StudioEditorObject struct {
	studio.Override
	Kind string `json:"kind"`
}
type StudioEditorContext struct {
	SelectedID string               `json:"selectedId"`
	CameraID   string               `json:"cameraId"`
	Time       float64              `json:"time"`
	Objects    []StudioEditorObject `json:"objects"`
}
type StudioSceneResponse struct {
	RequestID       string              `json:"requestId"`
	SessionID       string              `json:"sessionId"`
	StepID          int64               `json:"stepId"`
	ProjectRevision int64               `json:"projectRevision"`
	Context         StudioEditorContext `json:"context"`
}

var studioContextID = regexp.MustCompile(`^[A-Za-z0-9_./:-]{1,256}$`)

func validStudioContext(c StudioEditorContext) bool {
	if len(c.Objects) > 32 || math.IsNaN(c.Time) || math.IsInf(c.Time, 0) || c.Time < 0 || c.Time > 600 {
		return false
	}
	for _, id := range []string{c.SelectedID, c.CameraID} {
		if id != "" && !studioContextID.MatchString(id) {
			return false
		}
	}
	seen := map[string]bool{}
	for _, o := range c.Objects {
		if !studioContextID.MatchString(o.ID) || seen[o.ID] || len(o.Name) > 512 || len(o.Kind) > 32 || len(o.Color) > 16 {
			return false
		}
		seen[o.ID] = true
		for _, v := range []studio.Vec3{o.Position, o.Rotation, o.Scale} {
			if len(v) != 3 {
				return false
			}
			for _, n := range v {
				if math.IsNaN(n) || math.IsInf(n, 0) || math.Abs(n) > 1e8 {
					return false
				}
			}
		}
		if o.FOV != nil && (math.IsNaN(*o.FOV) || math.IsInf(*o.FOV, 0) || *o.FOV <= 0 || *o.FOV >= 180) {
			return false
		}
	}
	return true
}

// A completed read is the merge baseline, rather than the run's older acceptance snapshot.
func studioReadBaseline(tx *gorm.DB, run string, snap *studioSnapshot) (studio.Document, int64, int64, error) {
	var step Step
	e := tx.Where("run_id=? AND name='studio_read_scene' AND outcome='success' AND status='completed'", run).Order("id DESC").First(&step).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return snap.Document, 0, snap.Revision, nil
	}
	if e != nil {
		return studio.Document{}, 0, 0, e
	}
	var receipt struct {
		Details struct {
			Document     studio.Document `json:"document"`
			BaseRevision int64           `json:"baseRevision"`
		} `json:"details"`
	}
	if e := json.Unmarshal(step.Result, &receipt); e != nil {
		return studio.Document{}, 0, 0, e
	}
	return receipt.Details.Document, step.ID, receipt.Details.BaseRevision, nil
}

// Completing the read, its durable tool receipt and the River continuation share one transaction.
func (s *Service) RespondStudioScene(ctx context.Context, user, project, run string, in StudioSceneResponse) error {
	if s.Studios == nil || !validID(project) || !validID(run) || !validID(in.RequestID) || !validID(in.SessionID) || in.StepID < 1 || in.ProjectRevision < 0 || !validStudioContext(in.Context) {
		return ErrInvalid
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := userActive(tx, user); e != nil {
			return e
		}
		var r Run
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&r, "id=? AND user_id=?", run, user).Error; e != nil {
			return lookup(e)
		}
		var snap snapshot
		if e := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); e != nil {
			return e
		}
		if snap.Studio == nil || !snap.Studio.LiveScene || snap.Studio.ProjectID != project || r.SessionID != in.SessionID {
			return ErrNotFound
		}
		p, e := studio.LockProject(tx, user, project)
		if e != nil {
			return e
		}
		var step Step
		if e := tx.First(&step, "id=? AND run_id=? AND name='studio_read_scene'", in.StepID, run).Error; e != nil {
			return lookup(e)
		}
		if step.Status == "completed" {
			var receipt struct {
				Details struct {
					ResponseHash string `json:"responseHash"`
				} `json:"details"`
			}
			if json.Unmarshal(step.Result, &receipt) != nil || receipt.Details.ResponseHash != hash(in) {
				return ErrConflict
			}
			return nil
		}
		if r.Status != "waiting_external" || r.WaitKind != "studio_scene" || r.WaitStepID == nil || *r.WaitStepID != step.ID || r.StopRequested || r.WaitExpiresAt == nil || time.Now().After(*r.WaitExpiresAt) {
			return ErrConflict
		}
		if !studioBaseUnchanged(p, snap.Studio) {
			result := raw(map[string]any{"content": []any{map[string]string{"type": "text", "text": studio.ErrConflict.Error()}}, "details": map[string]any{"currentRevision": p.Revision}, "isError": true})
			_, e := s.completeTool(tx, &r, &step, step.Name, studio.ErrConflict.Error(), result)
			return e
		}
		if p.Revision < in.ProjectRevision {
			return studio.ErrConflict
		}
		var document studio.Document
		if e := json.Unmarshal(p.Document, &document); e != nil {
			return e
		}
		value := map[string]any{"baseRevision": p.Revision, "document": document, "editor": in.Context, "editorRevision": in.ProjectRevision, "responseHash": hash(in)}
		result := raw(map[string]any{"content": []any{map[string]string{"type": "text", "text": string(raw(value))}}, "details": value, "isError": false})
		if len(result) > 512*1024 {
			return ErrInvalid
		}
		if _, e := s.completeTool(tx, &r, &step, step.Name, "", result); e != nil {
			return e
		}
		return s.resumeRun(tx, &r)
	})
}

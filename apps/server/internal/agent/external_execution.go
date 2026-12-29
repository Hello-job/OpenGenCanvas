package agent

import (
	"context"
	"database/sql"
	"errors"
	"slices"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

const externalExecutionPrompt = `This run was explicitly requested through an authorized external client. Execute the requested canvas edits and user-selected media generation within the frozen run budget without browser confirmation or another approval question. The server saves proposals and archived results; no open page is required. Ask request_user_input only for genuinely missing creative inputs, never to reapprove the requested work. Report canvas conflicts and uncertain paid requests; never overwrite concurrent edits or resubmit an uncertain generation. A canvas link is for optional viewing, not an approval step.`

// External execution uses the ordinary canvas transaction, edit lease and save
// receipt. Generation workers still only archive media; this coordinator applies
// the already-authorized operation and binds its archived result separately.
func (s *Service) reconcileExternal(ctx context.Context, runID string) error {
	stopped := false
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		r, e := lockRun(tx, runID)
		if e != nil {
			return e
		}
		if e = s.reconcileExternalTx(tx, &r); e != nil {
			return e
		}
		stopped = !active(r)
		return nil
	})
	if err == nil && stopped {
		return errPaused
	}
	return err
}

// The caller owns the run row lock and has checked the execution generation.
// A savepoint makes a whole preparation/acceptance atomic, including River jobs.
func (s *Service) reconcileExternalTx(tx *gorm.DB, r *Run) error {
	if r.ExecutionSource != "connector" || !active(*r) || r.StopRequested || runCanvasID(*r) == "" {
		return nil
	}
	if e := userActive(tx, r.UserID); e != nil {
		return e
	}
	err := tx.Transaction(func(tx *gorm.DB) error { return s.applyExternalActions(tx, *r) })
	if err == nil {
		// Nested receipt/acceptance helpers append events using their own Run
		// value; reload before this caller can append a continuation event.
		return tx.First(r, "id = ?", r.ID).Error
	}
	code := ""
	switch {
	case errors.Is(err, canvas.ErrReadOnly), errors.Is(err, canvas.ErrConflict), errors.Is(err, canvas.ErrNotFound):
		code = "external_canvas_conflict"
	case errors.Is(err, canvas.ErrInvalid), errors.Is(err, generation.ErrInvalid), errors.Is(err, generation.ErrConflict), errors.Is(err, generation.ErrBusy), errors.Is(err, generation.ErrNotFound), errors.Is(err, models.ErrConflict), errors.Is(err, models.ErrNotFound), errors.Is(err, models.ErrInvalid), errors.Is(err, platform.ErrQuota), errors.Is(err, platform.ErrRate):
		code = "external_execution_blocked"
	default:
		return err
	}
	return s.finishTx(tx, r, code)
}

func (s *Service) applyExternalActions(tx *gorm.DB, r Run) error {
	var operations []CanvasOperation
	if e := tx.Where("run_id = ? AND status = 'pending'", r.ID).Order("created_at,id").Find(&operations).Error; e != nil {
		return e
	}
	var pending []MediaRequest
	if e := tx.Where("run_id = ? AND canvas_id IS NOT NULL AND status = 'pending'", r.ID).Order("created_at,id").Find(&pending).Error; e != nil {
		return e
	}
	var requests []MediaRequest
	if e := tx.Where("run_id = ? AND canvas_id IS NOT NULL AND status = 'approved' AND generation_task_id IS NOT NULL", r.ID).Order("created_at,id").Find(&requests).Error; e != nil {
		return e
	}
	completed := []MediaRequest{}
	for _, req := range requests {
		if s.Media == nil {
			return ErrUnavailable
		}
		task, e := s.Media.GetTx(tx, r.UserID, *req.GenerationTaskID)
		if e != nil {
			return e
		}
		if task.Status != "succeeded" || task.Result == nil {
			continue
		}
		req.Generation = &task
		if e = canvasResultState(tx, &req); e != nil {
			return e
		}
		switch req.CanvasResultState {
		case "saved":
			continue
		case "deleted", "superseded":
			return canvas.ErrConflict
		}
		completed = append(completed, req)
	}
	if len(operations)+len(pending)+len(completed) == 0 {
		return nil
	}
	ctx := tx.Statement.Context
	c := canvas.New(tx)
	canvasID := runCanvasID(r)
	// Claim only during an atomic write, never steal a browser's live lease.
	lease, e := c.Claim(ctx, r.UserID, canvasID, canvas.LeaseInput{SessionID: r.ID})
	if e != nil {
		return e
	}
	if !lease.Editable {
		return canvas.ErrReadOnly
	}
	access := canvas.Access{SessionID: r.ID, Generation: lease.Generation}
	service := *s
	service.DB = &database.DB{ORM: tx}
	for _, op := range operations {
		if op.CanvasID != canvasID || op.PermissionMode != "automatic" {
			return canvas.ErrInvalid
		}
		batch := op.Batch
		batch.Access = access
		if _, e = c.Save(ctx, r.UserID, canvasID, batch); e != nil {
			return e
		}
		if _, e = service.DecideCanvasOperation(ctx, r.UserID, op.ID, "applied", ""); e != nil {
			return e
		}
	}
	doc, e := c.Get(ctx, r.UserID, canvasID)
	if e != nil {
		return e
	}
	sqlTx, ok := tx.Statement.ConnPool.(*sql.Tx)
	if !ok {
		return ErrUnavailable
	}
	for _, req := range pending {
		if req.PermissionMode != "automatic" || req.CanvasID == nil || *req.CanvasID != canvasID {
			return canvas.ErrInvalid
		}
		in := CanvasSubmission{Revision: req.Revision, CanvasRevision: doc.Canvas.Revision, SessionID: access.SessionID, LeaseGeneration: access.Generation}
		if e = service.submitCanvasMediaTx(tx, sqlTx, r.UserID, req.ID, in, &req); e != nil {
			return e
		}
	}
	for _, req := range completed {
		// Use the canonical current graph. A deleted node, new task, changed input
		// or replacement asset is a conflict, never permission to restore old data.
		doc, e = c.Get(ctx, r.UserID, canvasID)
		if e != nil {
			return e
		}
		var node *canvas.Node
		for i := range doc.Nodes {
			if doc.Nodes[i].ID == *req.CanvasNodeID {
				node = &doc.Nodes[i]
				break
			}
		}
		if node == nil || node.TaskID != req.Generation.ID || node.Data.AssetID != "" {
			return canvas.ErrConflict
		}
		input, e := c.Execution(tx, r.UserID, canvasID, node.ID, doc.Canvas.Revision, access)
		if e != nil {
			return e
		}
		task := req.Generation
		if input.Kind != task.Kind || input.ModelID != task.ModelID || input.TemplateRevision != task.TemplateRevision || input.Prompt != task.Prompt || hash(input.Parameters) != hash(task.Parameters) || !slices.Equal(input.InputAssetIDs, task.InputAssetIDs) || !slices.Equal(input.InputVideoAssetIDs, task.InputVideoAssetIDs) {
			return canvas.ErrConflict
		}
		data := node.Data
		data.AssetID = task.Result.ID
		batch := canvas.Batch{Access: access, RequestID: req.ID, BaseRevision: doc.Canvas.Revision, Nodes: canvas.NodeBatch{Update: []canvas.NodeUpdate{{ID: node.ID, Changes: canvas.NodeChanges{Data: &data}}}}}
		if _, e = c.Save(ctx, r.UserID, canvasID, batch); e != nil {
			return e
		}
	}
	return c.Release(ctx, r.UserID, canvasID, access)
}

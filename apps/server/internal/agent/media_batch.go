package agent

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
)

func isMediaGenerationTool(name string) bool {
	name = currentToolName(name)
	return name == createMediaTool || name == createMediaBatchTool
}

type mediaPreparation struct {
	crew      imageCrew
	document  *canvas.Document
	batch     canvas.Batch
	targets   map[string]bool
	itemCount int
}

// The nested transaction is a savepoint: a rejected later item leaves no earlier
// proposal, queued job or canvas operation behind, while preserving the tool error.
func (s *Service) mediaBatchTool(tx *gorm.DB, r *Run, step *Step, args json.RawMessage) (any, string, error) {
	if r.MediaOptions.Followup != nil {
		return nil, "media_followup_limit", nil
	}
	var in struct {
		Items []json.RawMessage `json:"items"`
	}
	if decodeArgs(args, &in) != nil || len(in.Items) < 2 || len(in.Items) > 16 {
		return nil, "invalid_tool_arguments", nil
	}
	if s.Media == nil || s.Media.Queue == nil {
		return nil, "media_unavailable", nil
	}
	crew, e := s.imageCrewForRun(tx, *r)
	if e != nil {
		return nil, "", e
	}
	preparation := &mediaPreparation{crew: crew, targets: map[string]bool{}, itemCount: len(in.Items)}
	requests := []MediaRequest{}
	originalRun := *r
	var failure any
	code := ""
	invalid := errors.New("invalid_batch_item")
	err := tx.Transaction(func(tx *gorm.DB) error {
		for i, item := range in.Items {
			value, c, e := s.proposeMedia(tx, r, step, item, preparation)
			if e != nil {
				return e
			}
			if c != "" {
				failure, code = value, c
				if details, ok := value.(map[string]any); ok {
					issues, _ := details["issues"].([]toolIssue)
					for j := range issues {
						issues[j].Path = fmt.Sprintf("/items/%d%s", i, issues[j].Path)
					}
				}
				return invalid
			}
			requests = append(requests, value.(MediaRequest))
		}
		return s.prepareBatchCanvas(tx, r, step, preparation, requests)
	})
	if err != nil {
		*r = originalRun
	}
	if errors.Is(err, invalid) {
		return failure, code, nil
	}
	if err != nil {
		return nil, "", err
	}
	return map[string]any{"requests": requests, "complete": false}, "", nil
}

func (s *Service) prepareBatchCanvas(
	tx *gorm.DB, r *Run, step *Step, preparation *mediaPreparation, requests []MediaRequest,
) error {
	if preparation.document == nil {
		return nil
	}
	placeMediaNodes(*preparation.document, &preparation.batch, preparation.targets,
		r.MediaOptions.Context.SelectedNodeIDs)
	op, e := s.createCanvasOperation(tx, r, *step, "media_prepare", preparation.batch)
	if e != nil {
		return e
	}
	if e = tx.Model(&MediaRequest{}).Where("step_id = ?", step.ID).
		Update("canvas_operation_id", op.ID).Error; e != nil {
		return e
	}
	for i := range requests {
		requests[i].CanvasOperationID = &op.ID
	}
	return nil
}

type MediaBatchItem struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
}
type MediaBatchDecision struct {
	Requests []MediaBatchItem  `json:"requests"`
	Approve  bool              `json:"approve"`
	Canvas   *CanvasSubmission `json:"canvas,omitempty"`
}

// One explicit decision accepts the exact reviewed set in one DB/River transaction.
// Request IDs remain the generation idempotency keys, including a lost response.
func (s *Service) DecideMediaBatch(ctx context.Context, user, anchorID string, in MediaBatchDecision) ([]MediaRequest, error) {
	rows := []MediaRequest{}
	if !validID(anchorID) || len(in.Requests) < 2 || len(in.Requests) > 16 {
		return nil, ErrInvalid
	}
	revisions := map[string]int64{}
	for _, item := range in.Requests {
		if !validID(item.ID) || item.Revision < 1 || revisions[item.ID] != 0 {
			return nil, ErrInvalid
		}
		revisions[item.ID] = item.Revision
	}
	err := credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		if err := userActive(tx, user); err != nil {
			return err
		}
		var anchor MediaRequest
		if err := tx.Where("id = ? AND user_id = ?", anchorID, user).First(&anchor).Error; err != nil {
			return lookup(err)
		}
		// All per-item helpers acquire the same run lock before request/canvas locks.
		if err := tx.Where("step_id = ? AND run_id = ? AND user_id = ?", anchor.StepID, anchor.RunID, user).Order("created_at,id").Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) != len(in.Requests) {
			return ErrConflict
		}
		for i := range rows {
			req := &rows[i]
			revision := revisions[req.ID]
			if revision == 0 {
				return ErrConflict
			}
			var err error
			if in.Approve && req.CanvasID != nil {
				if in.Canvas == nil || in.Canvas.CanvasRevision < 0 || !validID(in.Canvas.SessionID) || in.Canvas.LeaseGeneration < 1 {
					return ErrInvalid
				}
				submission := *in.Canvas
				submission.Revision = revision
				err = s.submitCanvasMediaTx(tx, sqlTx, user, req.ID, submission, req)
			} else {
				err = s.decideMediaTx(tx, user, req.ID, MediaDecision{Revision: revision, Approve: in.Approve}, req)
			}
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	for i := range rows {
		if rows[i].GenerationTaskID != nil {
			task, err := s.Media.Get(ctx, user, *rows[i].GenerationTaskID)
			if err != nil {
				return nil, err
			}
			rows[i].Generation = &task
		}
	}
	return rows, nil
}

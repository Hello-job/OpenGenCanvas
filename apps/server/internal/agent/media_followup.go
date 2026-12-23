package agent

import (
	"errors"
	"gorm.io/gorm"
)

// A user-selected output scope. The accepted run freezes the original inputs in
// its encrypted snapshot; models cannot widen this operation to a whole batch.
type MediaFollowup struct {
	RequestID string `json:"requestId"`
	Mode      string `json:"mode"`
}

func (s *Service) mediaFollowupSource(tx *gorm.DB, user, session string, options MediaOptions) (*MediaRequest, error) {
	f := options.Followup
	if f == nil {
		return nil, nil
	}
	if !validID(f.RequestID) || (f.Mode != "retry" && f.Mode != "redo" && f.Mode != "revise") {
		return nil, ErrInvalid
	}
	var source MediaRequest
	if err := tx.Where("id = ? AND user_id = ? AND session_id = ?", f.RequestID, user, session).First(&source).Error; err != nil {
		return nil, lookup(err)
	}
	if s.Media == nil || source.GenerationTaskID == nil || source.Status != "approved" {
		return nil, ErrConflict
	}
	task, err := s.Media.Get(tx.Statement.Context, user, *source.GenerationTaskID)
	if err != nil {
		return nil, err
	}
	if (f.Mode == "retry" && task.Status != "failed") || (f.Mode != "retry" && task.Status != "succeeded") {
		return nil, ErrConflict
	}
	if source.CanvasID != nil {
		if options.Context == nil || options.Context.CanvasID != *source.CanvasID || source.CanvasNodeID == nil {
			return nil, ErrInvalid
		}
		doc, err := s.canvasDocument(tx, Run{UserID: user, MediaOptions: options})
		if err != nil {
			return nil, err
		}
		found := false
		for _, node := range doc.Nodes {
			if node.ID == *source.CanvasNodeID {
				found = true
				if node.TaskID != *source.GenerationTaskID || (task.Status == "succeeded" && (task.Result == nil || node.Data.AssetID != task.Result.ID)) {
					return nil, ErrConflict
				}
			}
		}
		if !found {
			return nil, ErrConflict
		}
	} else if options.Context != nil || options.Canvas != nil {
		return nil, ErrInvalid
	}
	selected := false
	for _, model := range options.selections(source.Kind) {
		if model.ID == source.ModelID && model.Revision == source.ModelRevision {
			selected = true
		}
	}
	if !selected {
		return nil, ErrConflict
	}
	return &source, nil
}

func (s *Service) frozenMediaFollowup(r Run) (*MediaRequest, error) {
	if r.MediaOptions.Followup == nil {
		return nil, nil
	}
	var snap snapshot
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
		return nil, err
	}
	if snap.MediaFollowup == nil || snap.MediaFollowup.ID != r.MediaOptions.Followup.RequestID {
		return nil, errors.New("invalid_media_followup")
	}
	return snap.MediaFollowup, nil
}

package agent

import (
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"strconv"
	"time"
)

type ReviewPreview struct {
	Kind        string           `json:"kind"`
	Artifact    *Artifact        `json:"artifact,omitempty"`
	Publication *CodePublication `json:"publication,omitempty"`
	Media       *MediaRequest    `json:"media,omitempty"`
}

func (s *Service) ReviewPreview(ctx context.Context, user, iid string) (ReviewPreview, error) {
	out := ReviewPreview{}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var item Interaction
		if err := tx.First(&item, "id=? AND user_id=? AND kind='review'", iid, user).Error; err != nil {
			return lookup(err)
		}
		var r Run
		if err := tx.First(&r, "id=? AND user_id=?", item.RunID, user).Error; err != nil {
			return lookup(err)
		}
		if item.Status == "pending" {
			if err := s.validateReviewAnswer(tx, r, item); err != nil {
				return err
			}
		}
		out.Kind = item.Subject.Kind
		switch out.Kind {
		case "draft":
			out.Artifact = &Artifact{}
			return lookup(tx.First(out.Artifact, "id=? AND session_id=?", item.Subject.ID, r.SessionID).Error)
		case "code":
			out.Publication = &CodePublication{}
			return lookup(tx.First(out.Publication, "id=?", item.Subject.ID).Error)
		case "media":
			out.Media = &MediaRequest{}
			if err := tx.First(out.Media,
				"id=? AND user_id=? AND session_id=?",
				item.Subject.ID,
				user,
				r.SessionID).Error; err != nil {
				return lookup(err)
			}
			if s.Media == nil || out.Media.GenerationTaskID == nil {
				return ErrUnavailable
			}
			task, err := s.Media.GetTx(tx, user, *out.Media.GenerationTaskID)
			if err != nil {
				return err
			}
			out.Media.Generation = &task
			return canvasResultState(tx, out.Media)
		}
		return ErrInvalid
	})
	return out, err
}

type ReviewSubject struct {
	Kind     string `json:"kind,omitempty"`
	ID       string `json:"id,omitempty"`
	Revision string `json:"revision,omitempty"`
}

func reviewDefinition() toolDefinition {
	return toolDefinition{"review_deliverable", "审阅成果",
		"Request acceptance of an exact saved deliverable only when review is needed or requested. " +
			"Does not grant tool or billing permissions. Use kind=draft with the saved content revision, " +
			"code with publication ID and project revision, or media with request ID and generation task ID. " +
			"A stale revision returns the current revision; inspect the result before requesting review again.",
		object(map[string]any{"kind": map[string]any{"type": "string", "enum": []string{"draft", "code", "media"}},
			"id": textSchema(36), "revision": textSchema(100)}, "kind", "id", "revision")}
}
func (s *Service) reviewTool(tx *gorm.DB, r *Run, step *Step, args json.RawMessage) (any, string, error) {
	var subject ReviewSubject
	if decodeArgs(args, &subject) != nil || !validID(subject.ID) || len(subject.Revision) > 100 {
		return nil, "invalid_tool_arguments", nil
	}
	revision, err := s.reviewRevision(tx, *r, subject)
	if errors.Is(err, ErrNotFound) || errors.Is(err, ErrInvalid) {
		return nil, err.Error(), nil
	}
	if err != nil {
		return nil, "", err
	}
	if subject.Revision != revision {
		return map[string]any{"revision": revision}, "review_revision_changed", nil
	}
	item := Interaction{ID: id(), RunID: r.ID, SessionID: r.SessionID, UserID: r.UserID, StepID: step.ID,
		Kind: "review", Subject: subject, Status: "pending", Revision: 1, Answers: []Answer{},
		ExpiresAt: time.Now().UTC().Add(24 * time.Hour), Questions: []Question{{ID: "review", Title: "审阅成果",
			Options: []QuestionOption{{ID: "accept",
				Label: "接受"},
				{ID: "revise",
					Label: "修改"},
				{ID: "stop",
					Label: "停止"}},
			AllowCustom: true}}}
	if err := tx.Create(&item).Error; err != nil {
		return nil, "", err
	}
	if err := appendEvent(tx, r, "interaction_requested", step); err != nil {
		return nil, "", err
	}
	if err := s.pauseRun(tx, r, "waiting_input", "review", step.ID, []string{subject.ID}); err != nil {
		return nil, "", err
	}
	return nil, "", errPaused
}
func (s *Service) reviewRevision(tx *gorm.DB, r Run, subject ReviewSubject) (string, error) {
	switch subject.Kind {
	case "draft":
		var a Artifact
		err := tx.First(&a, "id=? AND session_id=?", subject.ID, r.SessionID).Error
		return hash(a.Content), lookup(err)
	case "code":
		var publication CodePublication
		err := tx.Table("agent_code_publications AS p").Select("p.*").
			Joins("JOIN agent_code_projects c ON c.id=p.project_id").
			Where("p.id=? AND c.user_id=? AND c.session_id=? AND p.revision=c.revision",
				subject.ID,
				r.UserID,
				r.SessionID).Take(&publication).Error
		if err != nil {
			return "", lookup(err)
		}
		var child Run
		if err := tx.First(&child, "id=? AND user_id=?", publication.RunID, r.UserID).Error; err != nil {
			return "", lookup(err)
		}
		if err := s.validateCodePublication(tx, child, publication); err != nil {
			return "", err
		}
		return strconv.FormatInt(publication.Revision, 10), nil
	case "media":
		var request MediaRequest
		err := tx.First(&request, "id=? AND user_id=? AND session_id=?", subject.ID, r.UserID, r.SessionID).Error
		if err != nil {
			return "", lookup(err)
		}
		if request.GenerationTaskID == nil {
			return "", ErrInvalid
		}
		var count int64
		if err := tx.Table("image_tasks").Where("id=? AND status='succeeded'",
			*request.GenerationTaskID).Count(&count).Error; err != nil {
			return "", err
		}
		if count != 1 {
			return "", ErrInvalid
		}
		if err := canvasResultState(tx, &request); err != nil {
			return "", err
		}
		if request.CanvasID != nil && request.CanvasResultState != "saved" {
			return "", ErrInvalid
		}
		return *request.GenerationTaskID, nil
	}
	return "", ErrInvalid
}
func (s *Service) validateReviewAnswer(tx *gorm.DB, r Run, item Interaction) error {
	if item.Kind != "review" {
		return nil
	}
	revision, err := s.reviewRevision(tx, r, item.Subject)
	if err != nil || revision != item.Subject.Revision {
		return ErrConflict
	}
	return nil
}
func reviewStopped(item Interaction) bool {
	if item.Kind != "review" {
		return false
	}
	for _, a := range item.Answers {
		for _, option := range a.OptionIDs {
			if option == "stop" {
				return true
			}
		}
	}
	return false
}

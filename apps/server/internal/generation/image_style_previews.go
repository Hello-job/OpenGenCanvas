package generation

import (
	"context"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
)

type imageStylePreviewTask struct {
	TaskID        string `gorm:"primaryKey"`
	StyleID       string
	StyleRevision string
}

func (imageStylePreviewTask) TableName() string { return "image_style_preview_tasks" }

// CreateStylePreview is restricted to an administrator's personal scope, never a public input flag.
func (s *Service) CreateStylePreview(ctx context.Context, user string, in ImageToolInput) (ImageToolBatch, error) {
	return s.createToolImages(ctx, user, in, true)
}

func authorizeStylePreview(tx *gorm.DB, user string, in ImageToolInput, preview bool) error {
	if !preview {
		return nil
	}
	if err := platform.RequireAdmin(tx, user); err != nil {
		return err
	}
	if in.ScopeID != scope.PersonalID(user) || in.Count != 1 || in.Style == nil {
		return ErrInvalid
	}
	return nil
}

func recordStylePreview(tx *gorm.DB, task Task) error {
	if task.Style == nil {
		return ErrStyleInvalid
	}
	return tx.Create(&imageStylePreviewTask{TaskID: task.ID, StyleID: task.Style.ID,
		StyleRevision: task.Style.Revision}).Error
}

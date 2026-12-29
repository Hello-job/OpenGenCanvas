package assets

import (
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
	"time"
)

type Asset struct {
	ScopeID          string    `json:"scopeId"`
	ID               string    `json:"id" gorm:"primaryKey"`
	TaskID           string    `json:"-" gorm:"default:null"`
	UserID           string    `json:"-"`
	StorageProfileID *string   `json:"-"`
	StorageBackend   string    `json:"-"`
	StorageKey       string    `json:"-"`
	ContentType      string    `json:"contentType"`
	ByteSize         int64     `json:"byteSize"`
	Width            int       `json:"width"`
	Height           int       `json:"height"`
	DurationMS       int64     `json:"durationMs,omitempty" gorm:"->"`
	CreatedAt        time.Time `json:"createdAt"`
	URL              string    `json:"url" gorm:"-"`
}

func (Asset) TableName() string { return "image_assets" }

func (a *Asset) BeforeCreate(tx *gorm.DB) error {
	if a.TaskID != "" {
		var task struct{ ScopeID string }
		if err := tx.Table("image_tasks").Select("scope_id").Where("id=?", a.TaskID).Take(&task).Error; err != nil {
			return err
		}
		if a.ScopeID != "" && a.ScopeID != task.ScopeID {
			return scope.ErrForbidden
		}
		a.ScopeID = task.ScopeID
		return nil
	}
	return scope.DefaultPersonal(tx, a.UserID, &a.ScopeID)
}

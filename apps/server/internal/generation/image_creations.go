package generation

import (
	"encoding/json"
	"time"
)

type ImageCreationSelection struct {
	StudioProjectID  string                  `json:"studioProjectId,omitempty"`
	Targets          []ImageAdaptationTarget `json:"targets,omitempty"`
	RemakeReference  *ImageRemakeReference   `json:"remakeReference,omitempty"`
	Values           map[string]string       `json:"values,omitempty"`
	ID               string                  `json:"id"`
	Revision         int64                   `json:"revision"`
	BaseVersionID    string                  `json:"baseVersionId,omitempty"`
	TemplateID       string                  `json:"templateId"`
	TemplateRevision string                  `json:"templateRevision"`
	Slots            []int                   `json:"slots,omitempty"`
}

type ImageCreation struct {
	ID             string                 `json:"id" gorm:"primaryKey"`
	ScopeID        string                 `json:"scopeId"`
	UserID         string                 `json:"-"`
	Title          string                 `json:"title"`
	Revision       int64                  `json:"revision"`
	FinalVersionID *string                `json:"finalVersionId"`
	CreatedAt      time.Time              `json:"createdAt"`
	UpdatedAt      time.Time              `json:"updatedAt"`
	Versions       []ImageCreationVersion `json:"versions" gorm:"-"`
}

func (ImageCreation) TableName() string { return "image_creations" }

type ImageCreationVersion struct {
	References   []Asset        `json:"references" gorm:"-"`
	ID           string         `json:"id" gorm:"primaryKey"`
	CreationID   string         `json:"creationId"`
	Number       int            `json:"number"`
	ParentID     *string        `json:"parentId"`
	UserID       string         `json:"-"`
	RequestID    string         `json:"requestId"`
	TemplateID   string         `json:"templateId"`
	TemplateJSON string         `json:"-" gorm:"column:template_snapshot;type:jsonb"`
	Template     ImageTemplate  `json:"template" gorm:"-"`
	InputJSON    string         `json:"-" gorm:"column:input;type:jsonb"`
	Input        ImageToolInput `json:"input" gorm:"-"`
	CreatedAt    time.Time      `json:"createdAt"`
	Tasks        []Task         `json:"tasks" gorm:"-"`
}

func (ImageCreationVersion) TableName() string { return "image_creation_versions" }

type imageCreationSlot struct {
	VersionID string `gorm:"primaryKey"`
	Position  int    `gorm:"primaryKey"`
	TaskID    string
}

func (imageCreationSlot) TableName() string { return "image_creation_slots" }

type ImageCreationPage struct {
	Creations  []ImageCreation `json:"creations"`
	NextCursor *string         `json:"nextCursor"`
}

type ImageCreationUpdate struct {
	ScopeID        string `json:"scopeId"`
	Revision       int64  `json:"revision"`
	Title          string `json:"title,omitempty"`
	FinalVersionID string `json:"finalVersionId,omitempty"`
}

func (v *ImageCreationVersion) decode() error {
	if json.Unmarshal([]byte(v.InputJSON), &v.Input) != nil ||
		json.Unmarshal([]byte(v.TemplateJSON), &v.Template) != nil {
		return ErrInvalid
	}
	return nil
}

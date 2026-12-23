package studio

import (
	"encoding/json"
	"errors"
	"time"
)

var (
	ErrInvalid     = errors.New("invalid_studio_document")
	ErrNotFound    = errors.New("studio_not_found")
	ErrConflict    = errors.New("studio_revision_changed")
	ErrUnavailable = errors.New("studio_sandbox_unavailable")
	ErrBuild       = errors.New("studio_build_failed")
)

type Vec3 []float64
type Transform struct {
	Position Vec3 `json:"position"`
	Rotation Vec3 `json:"rotation"`
	Scale    Vec3 `json:"scale"`
}
type Entity struct {
	ID       string `json:"id"`
	ParentID string `json:"parentId,omitempty"`
	Kind     string `json:"kind"`
	Name     string `json:"name"`
	Transform
	AssetID   string  `json:"assetId,omitempty"`
	Color     string  `json:"color"`
	Visible   bool    `json:"visible"`
	FOV       float64 `json:"fov,omitempty"`
	Intensity float64 `json:"intensity,omitempty"`
	LightType string  `json:"lightType,omitempty"`
	Metalness float64 `json:"metalness"`
	Roughness float64 `json:"roughness"`
}
type Override struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Transform
	Visible bool     `json:"visible"`
	Color   string   `json:"color,omitempty"`
	FOV     *float64 `json:"fov,omitempty"`
}
type ActorKey struct {
	Time     float64 `json:"time"`
	Position Vec3    `json:"position"`
	Yaw      float64 `json:"yaw"`
}
type ActorTrack struct {
	ID           string     `json:"id"`
	ActorID      string     `json:"actorId"`
	Name         string     `json:"name"`
	FaceMovement bool       `json:"faceMovement"`
	Keys         []ActorKey `json:"keys"`
}
type CameraPath struct {
	ShotSize    string  `json:"shotSize,omitempty"`
	Height      string  `json:"height,omitempty"`
	FollowSpace string  `json:"followSpace,omitempty"`
	Tracking    string  `json:"tracking,omitempty"`
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	CameraID    string  `json:"cameraId"`
	Points      []Vec3  `json:"points"`
	TargetID    string  `json:"targetId,omitempty"`
	LookAt      Vec3    `json:"lookAt"`
	Start       float64 `json:"start"`
	Duration    float64 `json:"duration"`
	Easing      string  `json:"easing"`
	Closed      bool    `json:"closed"`
	Roll        float64 `json:"roll"`
}
type Shot struct {
	ID       string  `json:"id"`
	CameraID string  `json:"cameraId"`
	Start    float64 `json:"start"`
	End      float64 `json:"end"`
}
type Document struct {
	ActorTracks          []ActorTrack `json:"actorTracks,omitempty"`
	AppliedRunIDs        []string     `json:"appliedRunIds,omitempty"`
	Version              int          `json:"version"`
	BaseAssetID          string       `json:"baseAssetId,omitempty"`
	Source               string       `json:"source"`
	AspectRatio          string       `json:"aspectRatio"`
	Duration             float64      `json:"duration"`
	Background           string       `json:"background"`
	EnvironmentIntensity float64      `json:"environmentIntensity"`
	Entities             []Entity     `json:"entities"`
	Overrides            []Override   `json:"overrides"`
	Paths                []CameraPath `json:"paths"`
	Shots                []Shot       `json:"shots"`
	OutputIDs            []string     `json:"outputIds"`
}
type Project struct {
	DirectorCanvasID *string         `json:"-"`
	DirectorNodeID   *string         `json:"-"`
	ID               string          `json:"id" gorm:"primaryKey"`
	UserID           string          `json:"-"`
	Name             string          `json:"name"`
	Revision         int64           `json:"revision"`
	Document         json.RawMessage `json:"document,omitempty" gorm:"type:jsonb"`
	CreatedAt        time.Time       `json:"createdAt"`
	UpdatedAt        time.Time       `json:"updatedAt"`
	DeletedAt        *time.Time      `json:"-"`
}

func (Project) TableName() string { return "studio_projects" }

type Asset struct {
	ID               string          `json:"id" gorm:"primaryKey"`
	UserID           string          `json:"-"`
	ProjectID        string          `json:"projectId"`
	Name             string          `json:"name"`
	ContentType      string          `json:"contentType"`
	ByteSize         int64           `json:"byteSize"`
	Width            int             `json:"width"`
	Height           int             `json:"height"`
	StorageProfileID *string         `json:"-"`
	StorageBackend   string          `json:"-"`
	StorageKey       string          `json:"-"`
	Metadata         json.RawMessage `json:"metadata" gorm:"type:jsonb"`
	CreatedAt        time.Time       `json:"createdAt"`
	URL              string          `json:"url" gorm:"-"`
}

func (Asset) TableName() string { return "studio_assets" }

type Receipt struct {
	UserID    string `gorm:"primaryKey"`
	RequestID string `gorm:"primaryKey"`
	ProjectID string
	InputHash string
	Result    json.RawMessage `gorm:"type:jsonb"`
	CreatedAt time.Time
}

func (Receipt) TableName() string { return "studio_receipts" }

type SaveInput struct {
	RequestID    string   `json:"requestId"`
	BaseRevision int64    `json:"baseRevision"`
	Name         string   `json:"name"`
	Document     Document `json:"document"`
}
type BuildResult struct {
	Asset    Asset   `json:"asset"`
	Source   string  `json:"source"`
	Duration float64 `json:"duration"`
}
type Detail struct {
	Project Project `json:"project"`
	Assets  []Asset `json:"assets"`
}

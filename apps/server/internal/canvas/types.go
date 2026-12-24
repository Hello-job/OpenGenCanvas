package canvas

import (
	"errors"
	"gorm.io/gorm"
	"openmera.local/server/internal/imagetools"
	"openmera.local/server/internal/scope"
	"openmera.local/server/internal/studio"
	"time"
)

var (
	ErrInvalid    = errors.New("invalid_canvas_document")
	ErrNotFound   = errors.New("canvas_not_found")
	ErrConflict   = errors.New("canvas_revision_changed")
	ErrReadOnly   = errors.New("canvas_read_only")
	ErrNodeLocked = errors.New("canvas_node_locked")
)

const LeaseTTL = 45 * time.Second

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}
type Size struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}
type Viewport struct {
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
	Zoom float64 `json:"zoom"`
}
type Generation struct {
	ModelID          string                    `json:"modelId"`
	TemplateRevision string                    `json:"templateRevision"`
	Parameters       map[string]any            `json:"parameters"`
	Drafts           map[string]map[string]any `json:"drafts"`
}
type RepaintInput struct {
	SourceAssetID string `json:"sourceAssetId"`
	InputAssetID  string `json:"inputAssetId"`
}
type ExpandFrame struct {
	Width  int `json:"width"`
	Height int `json:"height"`
	X      int `json:"x"`
	Y      int `json:"y"`
}
type ImageOperation struct {
	Kind          string       `json:"kind"`
	SourceAssetID string       `json:"sourceAssetId"`
	Frame         *ExpandFrame `json:"frame,omitempty"`
	Selections    [][]int      `json:"selections,omitempty"`
}
type OutputSelection struct {
	TaskID     string `json:"taskId"`
	AssetID    string `json:"assetId"`
	BaseTaskID string `json:"baseTaskId,omitempty"`
}

type ScriptGroupSource struct {
	SourceImageVersionIDs []*string `json:"sourceImageVersionIds,omitempty"`
	Sequence              *int64    `json:"sequence,omitempty"`
	NodeID                string    `json:"nodeId"`
	Revision              int64     `json:"revision"`
	Kind                  string    `json:"kind"`
	ItemIDs               []string  `json:"itemIds"`
}
type GroupData struct {
	ScriptSource *ScriptGroupSource `json:"scriptSource,omitempty"`
	Members      []string           `json:"members"`
	Color        string             `json:"color"`
}
type StoryboardData struct {
	Rows        int       `json:"rows"`
	Columns     int       `json:"columns"`
	AspectRatio string    `json:"aspectRatio"`
	CellWidth   float64   `json:"cellWidth"`
	ShowNumbers bool      `json:"showNumbers"`
	Slots       []*string `json:"slots"`
}
type PromptPart struct {
	Type   string `json:"type"`
	Text   string `json:"text,omitempty"`
	NodeID string `json:"nodeId,omitempty"`
}
type AudioDraft struct {
	VoiceID     string       `json:"voiceId,omitempty"`
	Prompt      string       `json:"prompt"`
	PromptParts []PromptPart `json:"promptParts,omitempty"`
	Generation  *Generation  `json:"generation,omitempty"`
}
type AudioConfig struct {
	VoiceID string                `json:"voiceId,omitempty"`
	Mode    string                `json:"mode"`
	Drafts  map[string]AudioDraft `json:"drafts"`
}
type TimelineClip struct {
	AssetID string  `json:"assetId"`
	AudioID string  `json:"audioId,omitempty"`
	Start   float64 `json:"start"`
	End     float64 `json:"end"`
	Mute    bool    `json:"mute"`
}
type Authoring struct {
	Timeline      []TimelineClip `json:"timeline,omitempty"`
	Instruction   *string        `json:"instruction,omitempty"`
	TextModelID   string         `json:"textModelId,omitempty"`
	MutedTaskID   string         `json:"mutedTaskId,omitempty"`
	VideoEffectID string         `json:"videoEffectId,omitempty"`
	VideoMode     string         `json:"videoMode,omitempty"`
	VideoCount    int            `json:"videoCount,omitempty"`
	SVG           string         `json:"svg,omitempty"`
}

type Data struct {
	Authoring        *Authoring                `json:"authoring,omitempty"`
	CinemaLook       *CinemaLook               `json:"cinemaLook,omitempty"`
	ImageBatch       *ImageBatch               `json:"imageBatch,omitempty"`
	ImageEditor      *ImageEditorDocument      `json:"imageEditor,omitempty"`
	ImageAnalysis    *ImageAnalysis            `json:"imageAnalysis,omitempty"`
	ImageStyle       *imagetools.Style         `json:"imageStyle,omitempty"`
	ImageRecipe      *imagetools.Recipe        `json:"imageRecipe,omitempty"`
	ScriptView       *ScriptView               `json:"scriptView,omitempty"`
	Script           *ScriptDocument           `json:"script,omitempty"`
	Director         *DirectorDeskNodeDocument `json:"director,omitempty"`
	Audio            *AudioConfig              `json:"audio,omitempty"`
	LayerComposition *LayerComposition         `json:"layerComposition,omitempty"`
	ImageOperation   *ImageOperation           `json:"imageOperation,omitempty"`
	OutputSelection  *OutputSelection          `json:"outputSelection,omitempty"`
	Group            *GroupData                `json:"group,omitempty"`
	Storyboard       *StoryboardData           `json:"storyboard,omitempty"`
	Repaint          *RepaintInput             `json:"repaint,omitempty"`
	Text             string                    `json:"text"`
	RichText         *TextBlock                `json:"richText,omitempty"`
	TextColor        string                    `json:"textColor,omitempty"`
	Prompt           string                    `json:"prompt"`
	PromptParts      []PromptPart              `json:"promptParts,omitempty"`
	Generation       *Generation               `json:"generation,omitempty"`
	AssetID          string                    `json:"assetId,omitempty"`
}
type Asset struct {
	DurationMS  int64     `json:"durationMs,omitempty" gorm:"->"`
	ScopeID     string    `json:"scopeId"`
	ID          string    `json:"id"`
	ContentType string    `json:"contentType"`
	ByteSize    int64     `json:"byteSize"`
	Width       int       `json:"width"`
	Height      int       `json:"height"`
	CreatedAt   time.Time `json:"createdAt"`
	URL         string    `json:"url" gorm:"-"`
}

func (Asset) TableName() string { return "image_assets" }

type Node struct {
	Version        int64          `json:"version,omitempty"`
	ID             string         `json:"id"`
	Type           string         `json:"type"`
	SchemaVersion  int            `json:"schemaVersion"`
	Name           string         `json:"name"`
	Position       Point          `json:"position"`
	Size           Size           `json:"size"`
	ZIndex         int            `json:"zIndex"`
	Data           Data           `json:"data"`
	TaskID         string         `json:"taskId,omitempty"`
	DirectorAssets []Asset        `json:"directorAssets,omitempty"`
	DirectorModels []studio.Asset `json:"directorModels,omitempty"`
	ScriptAssets   []Asset        `json:"scriptAssets,omitempty"`
	LayerAssets    []Asset        `json:"layerAssets,omitempty"`
	Result         *Asset         `json:"result,omitempty"`
}
type Edge struct {
	Version    int64  `json:"version,omitempty"`
	ID         string `json:"id"`
	Source     string `json:"source"`
	Target     string `json:"target"`
	SourcePort string `json:"sourcePort"`
	TargetPort string `json:"targetPort"`
	Order      int    `json:"order"`
}
type Summary struct {
	PreviewImageAssetID string    `json:"previewImageAssetId,omitempty" gorm:"-"`
	StudioBriefNodeID   *string   `json:"studioBriefNodeId,omitempty"`
	StudioKind          string    `json:"studioKind,omitempty"`
	StudioInputHash     string    `json:"-"`
	ScopeID             string    `json:"scopeId"`
	CanEdit             bool      `json:"canEdit" gorm:"-"`
	MembershipVersion   int64     `json:"-" gorm:"-"`
	ID                  string    `json:"id" gorm:"primaryKey"`
	OwnerID             string    `json:"-"`
	Name                string    `json:"name"`
	Revision            int64     `json:"revision"`
	ViewportX           float64   `json:"-"`
	ViewportY           float64   `json:"-"`
	ViewportZoom        float64   `json:"-"`
	CreatedAt           time.Time `json:"createdAt"`
	UpdatedAt           time.Time `json:"updatedAt"`
}

func (Summary) TableName() string { return "canvases" }
func (s *Summary) BeforeCreate(tx *gorm.DB) error {
	return scope.DefaultPersonal(tx, s.OwnerID, &s.ScopeID)
}

type Document struct {
	Canvas   Summary  `json:"canvas"`
	Viewport Viewport `json:"viewport"`
	Nodes    []Node   `json:"nodes"`
	Edges    []Edge   `json:"edges"`
}
type Access struct {
	Collaboration *WriteContext `json:"collaboration,omitempty"`
	SessionID     string        `json:"sessionId"`
	Generation    int64         `json:"generation"`
}
type LeaseInput struct {
	SessionID  string `json:"sessionId"`
	Generation int64  `json:"generation"`
	Takeover   bool   `json:"takeover"`
}
type Lease struct {
	Collaboration bool      `json:"collaboration,omitempty"`
	CanEdit       bool      `json:"canEdit"`
	Editable      bool      `json:"editable"`
	Generation    int64     `json:"generation"`
	ExpiresAt     time.Time `json:"expiresAt"`
}
type NodeChanges struct {
	ExpectedTaskID *string `json:"expectedTaskId,omitempty"`
	Name           *string `json:"name"`
	Position       *Point  `json:"position"`
	Size           *Size   `json:"size"`
	ZIndex         *int    `json:"zIndex"`
	Data           *Data   `json:"data"`
}
type NodeUpdate struct {
	ID      string      `json:"id"`
	Changes NodeChanges `json:"changes"`
}
type EdgeUpdate struct {
	ID      string `json:"id"`
	Changes Edge   `json:"changes"`
}
type NodeBatch struct {
	Create []Node       `json:"create"`
	Update []NodeUpdate `json:"update"`
	Delete []string     `json:"delete"`
}
type EdgeBatch struct {
	Create []Edge       `json:"create"`
	Update []EdgeUpdate `json:"update"`
	Delete []string     `json:"delete"`
}
type Batch struct {
	ScriptApply *ScriptApply `json:"scriptApply,omitempty"`
	Access
	RequestID    string    `json:"requestId"`
	BaseRevision int64     `json:"baseRevision"`
	Name         *string   `json:"name,omitempty"`
	Viewport     *Viewport `json:"viewport,omitempty"`
	Nodes        NodeBatch `json:"nodes"`
	Edges        EdgeBatch `json:"edges"`
}
type NodeResult struct {
	Created []Node   `json:"created"`
	Updated []Node   `json:"updated"`
	Deleted []string `json:"deleted"`
}
type EdgeResult struct {
	Created []Edge   `json:"created"`
	Updated []Edge   `json:"updated"`
	Deleted []string `json:"deleted"`
}
type BatchResult struct {
	Canvas   Summary    `json:"canvas"`
	Viewport Viewport   `json:"viewport"`
	Nodes    NodeResult `json:"nodes"`
	Edges    EdgeResult `json:"edges"`
}
type nodeRow struct {
	CanvasID                            string `gorm:"primaryKey"`
	ID                                  string `gorm:"primaryKey"`
	Type                                string
	SchemaVersion                       int
	Name                                string
	PositionX, PositionY, Width, Height float64
	ZIndex                              int
	Data                                string `gorm:"type:jsonb"`
	LastTaskID                          *string
	CreatedAt, UpdatedAt                time.Time
}

func (nodeRow) TableName() string { return "canvas_nodes" }

type edgeRow struct {
	CanvasID                                               string `gorm:"primaryKey"`
	ID                                                     string `gorm:"primaryKey"`
	SourceNodeID, TargetNodeID, SourcePortID, TargetPortID string
	InputOrder                                             int
	CreatedAt, UpdatedAt                                   time.Time
}

func (edgeRow) TableName() string { return "canvas_edges" }

type leaseRow struct {
	UserID            *string
	MembershipVersion int64
	CanvasID          string `gorm:"primaryKey"`
	SessionID         *string
	Generation        int64
	ExpiresAt         time.Time
}

func (leaseRow) TableName() string { return "canvas_edit_leases" }

type saveRow struct {
	UserID      string
	CanvasID    string `gorm:"primaryKey"`
	RequestID   string `gorm:"primaryKey"`
	RequestHash string
	ContentHash string
	Response    string `gorm:"type:jsonb"`
	CreatedAt   time.Time
}

func (saveRow) TableName() string { return "canvas_save_requests" }

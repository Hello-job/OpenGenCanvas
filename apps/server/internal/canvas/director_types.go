package canvas

// Persistent director document. URLs and editor/playback state are never stored.
type DirectorVector3 []float64
type DirectorPreview struct {
	AssetID string `json:"assetId"`
}
type DirectorSceneSettings struct {
	Scale             float64         `json:"scale"`
	Position          DirectorVector3 `json:"position"`
	Rotation          DirectorVector3 `json:"rotation"`
	BackgroundColor   string          `json:"backgroundColor"`
	FlatBackground    bool            `json:"flatBackground,omitempty"`
	PanoramaRotation  float64         `json:"panoramaRotation"`
	PanoramaRadius    float64         `json:"panoramaRadius"`
	LabelsVisible     *bool           `json:"labelsVisible"`
	CameraRigsVisible *bool           `json:"cameraRigsVisible,omitempty"`
	GridVisible       *bool           `json:"gridVisible"`
	GroundVisible     *bool           `json:"groundVisible"`
	PanoramaAssetID   string          `json:"panoramaAssetId,omitempty"`
}
type DirectorPropertyKey struct {
	Time  *float64 `json:"time"`
	Value *float64 `json:"value"`
}

type DirectorCameraFraming struct {
	CenterX *float64 `json:"centerX"`
	CenterY *float64 `json:"centerY"`
	Scale   float64  `json:"scale"`
	Aspect  *float64 `json:"aspect,omitempty"`
}

type DirectorSceneObject struct {
	Framing               *DirectorCameraFraming           `json:"framing,omitempty"`
	Animation             map[string][]DirectorPropertyKey `json:"animation,omitempty"`
	ID                    string                           `json:"id"`
	Kind                  string                           `json:"kind"`
	Name                  string                           `json:"name"`
	CrowdID               string                           `json:"crowdId,omitempty"`
	Visible               *bool                            `json:"visible,omitempty"`
	Position              DirectorVector3                  `json:"position"`
	Rotation              DirectorVector3                  `json:"rotation"`
	Scale                 DirectorVector3                  `json:"scale"`
	Color                 string                           `json:"color,omitempty"`
	FOV                   *float64                         `json:"fov,omitempty"`
	LookAtTargetID        string                           `json:"lookAtTargetId,omitempty"`
	LookAtPosition        DirectorVector3                  `json:"lookAtPosition,omitempty"`
	CharacterModelID      string                           `json:"characterModelId,omitempty"`
	CharacterBodyType     string                           `json:"characterBodyType,omitempty"`
	CharacterPoseID       string                           `json:"characterPoseId,omitempty"`
	CharacterPoseControls map[string]float64               `json:"characterPoseControls,omitzero"`
	CharacterActionID     string                           `json:"characterActionId,omitempty"`
	MotionPath            *DirectorCharacterMotionPath     `json:"motionPath,omitempty"`
	PropModelVersion      int                              `json:"propModelVersion,omitempty"`
	PropModelID           string                           `json:"propModelId,omitempty"`
	ModelAssetID          string                           `json:"modelAssetId,omitempty"`
	ModelProjectID        string                           `json:"modelProjectId,omitempty"`
}
type DirectorCharacterMotionPath struct {
	Interpolation string                        `json:"interpolation"`
	SpeedMode     string                        `json:"speedMode"`
	Start         *float64                      `json:"start,omitempty"`
	Duration      *float64                      `json:"duration,omitempty"`
	Keyframes     []DirectorCharacterRoutePoint `json:"keyframes"`
}
type DirectorCharacterRoutePoint struct {
	ID            string          `json:"id"`
	Time          float64         `json:"time"`
	Position      DirectorVector3 `json:"position"`
	Rotation      DirectorVector3 `json:"rotation"`
	ActionID      string          `json:"actionId,omitempty"`
	FacingMode    string          `json:"facingMode"`
	PointBehavior string          `json:"pointBehavior"`
	HoldSeconds   float64         `json:"holdSeconds"`
	HoldAction    string          `json:"holdAction"`
	HoldActionID  string          `json:"holdActionId,omitempty"`
}
type DirectorCameraPath struct {
	ID             string                    `json:"id"`
	Name           string                    `json:"name"`
	Points         []DirectorCameraPathPoint `json:"points"`
	Closed         *bool                     `json:"closed"`
	Easing         string                    `json:"easing"`
	LookAtTargetID string                    `json:"lookAtTargetId,omitempty"`
	LookAtPosition DirectorVector3           `json:"lookAtPosition,omitempty"`
	CreatedAt      string                    `json:"createdAt"`
}
type DirectorCameraPathPoint struct {
	ID          string          `json:"id"`
	Position    DirectorVector3 `json:"position"`
	InTangent   DirectorVector3 `json:"inTangent"`
	OutTangent  DirectorVector3 `json:"outTangent"`
	TangentMode string          `json:"tangentMode"`
	Speed       float64         `json:"speed"`
	Roll        float64         `json:"roll"`
	FOV         float64         `json:"fov"`
	TimeK       *float64        `json:"timeK,omitempty"`
}
type DirectorCameraTimeline struct {
	Tracks []DirectorCameraTimelineTrack `json:"tracks"`
}
type DirectorCameraTimelineTrack struct {
	ID    string                       `json:"id"`
	Name  string                       `json:"name"`
	Kind  string                       `json:"kind"`
	Clips []DirectorCameraTimelineClip `json:"clips"`
}
type DirectorCameraTimelineClip struct {
	ID       string  `json:"id"`
	PathID   string  `json:"pathId"`
	Name     string  `json:"name"`
	Start    float64 `json:"start"`
	Duration float64 `json:"duration"`
}
type DirectorCameraShot struct {
	ID        string `json:"id"`
	CameraID  string `json:"cameraId"`
	Name      string `json:"name"`
	AssetID   string `json:"assetId"`
	CreatedAt string `json:"createdAt"`
}
type DirectorDeskProject struct {
	TimelineFPS      *int                    `json:"timelineFps,omitempty"`
	Scene            DirectorSceneSettings   `json:"scene"`
	Objects          []DirectorSceneObject   `json:"objects"`
	ActiveCameraID   string                  `json:"activeCameraId"`
	AspectRatio      string                  `json:"aspectRatio,omitempty"`
	CameraShots      []DirectorCameraShot    `json:"cameraShots,omitzero"`
	TimelineDuration *float64                `json:"timelineDuration,omitempty"`
	CameraPaths      []DirectorCameraPath    `json:"cameraPaths,omitzero"`
	CameraTimeline   *DirectorCameraTimeline `json:"cameraTimeline,omitempty"`
}
type DirectorGeneration struct {
	Outputs           []DirectorOutput `json:"outputs,omitempty"`
	ConversationID    string           `json:"conversationId,omitempty"`
	DocumentUpdatedAt string           `json:"documentUpdatedAt"`
	RequestID         string           `json:"requestId"`
	ModelID           string           `json:"modelId"`
	ModelRevision     string           `json:"modelRevision"`
	Prompt            string           `json:"prompt"`
	Status            string           `json:"status"`
}

// Output receipts live with the accepted director result. IDs are stable across
// refresh/recovery; status changes and output-node insertion share a canvas batch.
type DirectorOutput struct {
	DocumentUpdatedAt string `json:"documentUpdatedAt"`
	ID                string `json:"id"`
	Kind              string `json:"kind"`
	CameraID          string `json:"cameraId"`
	Status            string `json:"status"`
}
type DirectorDeskNodeDocument struct {
	Generation    *DirectorGeneration `json:"generation,omitempty"`
	SchemaVersion int                 `json:"schemaVersion"`
	Project       DirectorDeskProject `json:"project"`
	Preview       *DirectorPreview    `json:"preview,omitempty"`
	UpdatedAt     string              `json:"updatedAt"`
}

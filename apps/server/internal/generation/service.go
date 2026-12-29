package generation

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"time"

	"github.com/riverqueue/river"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/imagetools"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

var (
	ErrInvalid            = errors.New("invalid_image_generation")
	ErrNotFound           = errors.New("image_task_not_found")
	ErrConflict           = errors.New("image_request_conflict")
	ErrBusy               = errors.New("too_many_image_tasks")
	ErrVideoInputDelivery = errors.New("video_input_delivery_unavailable")
)
var active = []string{"queued", "submitting", "processing", "saving"}

type Input struct {
	QuoteID                string `json:"quoteId,omitempty"`
	retake                 *VideoRetake
	avatar                 *DigitalHumanSpeech
	canvasBatchSize        int
	ImageRecipe            *imagetools.Recipe `json:"imageRecipe,omitempty"`
	agentReferenceAssetIDs []string
	toolImage              bool
	toolVideo              bool
	toolUserPrompt         string
	toolTemplateJSON       string
	toolStyleJSON          string
	toolProductJSON        string
	Collaboration          *canvas.WriteContext `json:"collaboration,omitempty"`
	LegacyBilling          bool                 `json:"-"`
	ParentChargeID         string               `json:"-"`
	ScopeID                string               `json:"scopeId,omitempty"`
	VoiceID                string               `json:"voiceId,omitempty"`
	voicePreview           bool
	voicePreviewHash       string
	AudioMode              string                 `json:"audioMode,omitempty"`
	ImageOperation         *canvas.ImageOperation `json:"imageOperation,omitempty"`
	CanvasID               string                 `json:"canvasId,omitempty"`
	CanvasRevision         int64                  `json:"canvasRevision,omitempty"`
	SessionID              string                 `json:"sessionId,omitempty"`
	LeaseGeneration        int64                  `json:"leaseGeneration,omitempty"`
	RequestID              string                 `json:"requestId"`
	NodeID                 string                 `json:"nodeId"`
	ModelID                string                 `json:"modelId"`
	TemplateRevision       string                 `json:"templateRevision"`
	Prompt                 string                 `json:"prompt"`
	Parameters             map[string]any         `json:"parameters"`
	InputAssetIDs          []string               `json:"inputAssetIds"`
	InputVideoAssetIDs     []string               `json:"inputVideoAssetIds,omitempty"`
	InputAudioAssetIDs     []string               `json:"inputAudioAssetIds,omitempty"`
	VideoMode              string                 `json:"videoMode,omitempty"`
	VideoEffectID          string                 `json:"videoEffectId,omitempty"`
	DraftAssetID           string                 `json:"draftAssetId,omitempty"`
}
type Task struct {
	CanvasNodePrompt       *string                    `json:"-"`
	Synchronous            bool                       `json:"-"`
	NewAPIReceipts         bool                       `json:"-" gorm:"column:new_api_receipts"`
	RouteAttempt           int                        `json:"-" gorm:"default:1"`
	Retake                 *VideoRetake               `json:"retake,omitempty" gorm:"serializer:json;type:jsonb"`
	DigitalHuman           *DigitalHumanSpeech        `json:"digitalHuman,omitempty" gorm:"serializer:json;type:jsonb"`
	ImageTemplateJSON      string                     `json:"-" gorm:"column:image_template;type:jsonb;default:null"`
	ImageTemplate          *ImageTemplateTaskSnapshot `json:"imageTemplate,omitempty" gorm:"-"`
	ProductSetJSON         string                     `json:"-" gorm:"column:product_set;type:jsonb;default:null"`
	ProductSet             *ProductSetSnapshot        `json:"productSet,omitempty" gorm:"-"`
	UserPrompt             string                     `json:"userPrompt,omitempty"`
	ImageStyleJSON         string                     `json:"-" gorm:"column:image_style;type:jsonb;default:'null'"`
	Style                  *ImageStyle                `json:"style,omitempty" gorm:"-"`
	Source                 string                     `json:"source,omitempty"`
	BillingProtocol        int                        `json:"-"`
	Billing                *credits.Receipt           `json:"billing,omitempty" gorm:"-"`
	ScopeID                string                     `json:"scopeId"`
	CanvasWriteOwner       string                     `json:"canvasWriteOwner,omitempty" gorm:"-"`
	VoiceID                *string                    `json:"voiceId,omitempty"`
	VoicePreview           bool                       `json:"voicePreview,omitempty"`
	AudioMode              string                     `json:"audioMode,omitempty"`
	AudioOutputs           []AudioOutput              `json:"audioOutputs,omitempty" gorm:"-"`
	ImageOperationJSON     string                     `json:"-" gorm:"column:image_operation;type:jsonb;default:'null'"`
	ImageOperation         *canvas.ImageOperation     `json:"imageOperation,omitempty" gorm:"-"`
	Outputs                []Output                   `json:"outputs,omitempty" gorm:"-"`
	StorageProfileID       *string                    `json:"-"`
	Kind                   string                     `json:"kind"`
	CanvasID               *string                    `json:"canvasId,omitempty"`
	ID                     string                     `json:"id" gorm:"primaryKey"`
	UserID                 string                     `json:"-"`
	RequestID              string                     `json:"requestId"`
	RequestHash            string                     `json:"-"`
	NodeID                 string                     `json:"nodeId,omitempty" gorm:"default:null"`
	ModelID                string                     `json:"modelId"`
	ConnectionID           string                     `json:"-"`
	ModelName              string                     `json:"modelName"`
	TemplateRevision       string                     `json:"templateRevision"`
	UpstreamModel          string                     `json:"-"`
	Prompt                 string                     `json:"prompt"`
	ParametersJSON         string                     `json:"-" gorm:"column:parameters;type:jsonb"`
	InputAssetsJSON        string                     `json:"-" gorm:"column:input_asset_ids;type:jsonb"`
	InputVideosJSON        string                     `json:"-" gorm:"column:input_video_asset_ids;type:jsonb;default:'[]'"`
	InputVideoAssetIDs     []string                   `json:"inputVideoAssetIds,omitempty" gorm:"-"`
	InputAudioJSON         string                     `json:"-" gorm:"column:input_audio_asset_ids;type:jsonb;default:'[]'"`
	InputAudioAssetIDs     []string                   `json:"inputAudioAssetIds,omitempty" gorm:"-"`
	Parameters             map[string]any             `json:"parameters" gorm:"-"`
	InputAssetIDs          []string                   `json:"inputAssetIds" gorm:"-"`
	EncryptedRuntime       []byte                     `json:"-"`
	RecoveryResultVerified *bool                      `json:"-"`
	EncryptedResult        []byte                     `json:"-"`
	GatewayRequestID       string                     `json:"-"`
	UpstreamTaskID         string                     `json:"-"`
	Status                 string                     `json:"status"`
	Progress               int                        `json:"progress"`
	ErrorCode              string                     `json:"errorCode"`
	MediaAction            *MediaTaskAction           `json:"mediaAction,omitempty" gorm:"-"`
	CanCancel              bool                       `json:"canCancel,omitempty" gorm:"-"`
	CanRecover             bool                       `json:"canRecover,omitempty" gorm:"-"`
	CanReconcile           bool                       `json:"canReconcile,omitempty" gorm:"-"`
	CreatedAt              time.Time                  `json:"createdAt"`
	UpdatedAt              time.Time                  `json:"updatedAt"`
	StartedAt              *time.Time                 `json:"startedAt,omitempty"`
	CompletedAt            *time.Time                 `json:"completedAt,omitempty"`
	Result                 *Asset                     `json:"result,omitempty" gorm:"-"`
}

func (Task) TableName() string { return "image_tasks" }
func (t *Task) BeforeCreate(tx *gorm.DB) error {
	return scope.DefaultPersonal(tx, t.UserID, &t.ScopeID)
}

type Asset = assets.Asset

type Service struct {
	Gateway      *newapi.Client
	InputBaseURL string
	Canvases     *canvas.Service
	DB           *database.DB
	Models       *storefront.Service
	Upstream     *apimart.Client
	Storage      *storage.Store
	Queue        *river.Client[*sql.Tx]
}

func New(db *database.DB, m *storefront.Service, c *apimart.Client, store *storage.Store) *Service {
	return &Service{DB: db, Models: m, Upstream: c, Storage: store}
}
func validID(id string) bool {
	if len(id) != 36 || id[8] != '-' || id[13] != '-' || id[18] != '-' || id[23] != '-' {
		return false
	}
	_, e := hex.DecodeString(strings.ReplaceAll(id, "-", ""))
	return e == nil
}
func newID() string {
	var b [16]byte
	if _, e := rand.Read(b[:]); e != nil {
		panic("random source unavailable")
	}
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	v := hex.EncodeToString(b[:])
	return v[:8] + "-" + v[8:12] + "-" + v[12:16] + "-" + v[16:20] + "-" + v[20:]
}

// runtimeSnapshot is encrypted before persistence; never marshal it into an HTTP response or log.
type runtimeSnapshot struct {
	VideoMode                               string                    `json:",omitempty"`
	DraftTaskID                             string                    `json:",omitempty"`
	NewAPIReceipts                          bool                      `json:",omitempty"`
	Route                                   storefront.RouteSelection `json:",omitempty"`
	Alternatives                            []mediaAlternative        `json:",omitempty"`
	Emotion                                 *emotionSnapshot          `json:",omitempty"`
	ImageOutput                             *imagetools.Output        `json:",omitempty"`
	ImagePrompt                             string                    `json:",omitempty"`
	VoiceKey                                string                    `json:",omitempty"`
	ImageOperation                          *imageOperationSnapshot   `json:",omitempty"`
	Policy                                  *platform.Policy
	Provider, BaseURL, APIKey               string
	Headers                                 map[string]string
	RequestTimeoutSeconds, ConcurrencyLimit int
	Repaint                                 *repaintSnapshot      `json:",omitempty"`
	Protocol                                *models.MediaProtocol `json:",omitempty"`
	InputBaseURL                            string                `json:",omitempty"`
}

func snapshot(c models.RuntimeConnection) runtimeSnapshot {
	return runtimeSnapshot{Provider: c.Provider, NewAPIReceipts: c.NewAPIReceipts,
		BaseURL:               c.BaseURL,
		APIKey:                c.APIKey,
		Headers:               c.Headers,
		RequestTimeoutSeconds: c.RequestTimeoutSeconds,
		ConcurrencyLimit:      c.ConcurrencyLimit}
}
func (c runtimeSnapshot) connection() models.RuntimeConnection {
	return models.RuntimeConnection{Provider: c.Provider, NewAPIReceipts: c.NewAPIReceipts,
		BaseURL:               c.BaseURL,
		APIKey:                c.APIKey,
		Headers:               c.Headers,
		RequestTimeoutSeconds: c.RequestTimeoutSeconds,
		ConcurrencyLimit:      c.ConcurrencyLimit}
}

func (s *Service) Create(ctx context.Context, user string, in Input) (Task, error) {
	return s.create(ctx, user, in, "image")
}
func (s *Service) CreateAudio(ctx context.Context, user string, in Input) (Task, error) {
	if s.Canvases == nil || in.CanvasID == "" {
		return Task{}, ErrInvalid
	}
	return s.create(ctx, user, in, "audio")
}
func (s *Service) CreateVideo(ctx context.Context, user string, in Input) (Task, error) {
	return s.create(ctx, user, in, "video")
}
func (s *Service) create(ctx context.Context, user string, in Input, kind string) (Task, error) {
	if (s.Canvases != nil &&
		!validID(in.CanvasID)) ||
		(in.CanvasID != "" &&
			(s.Canvases == nil ||
				!validID(in.CanvasID))) {
		return Task{}, ErrInvalid
	}

	var task Task
	e := credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		var e error
		task, e = s.createTx(ctx, tx, sqlTx, user, in, kind)
		return e
	})
	if e != nil {
		return Task{}, e
	}
	return s.Get(ctx, user, task.ID)
}

// CreateAgentTaskTx is called only after Agent ownership/approval validation.
// It intentionally produces a standalone media asset, never a canvas write.
func (s *Service) CreateAgentTaskTx(ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, user string, in Input, kind string) (Task, error) {
	if (in.ScopeID != "" &&
		in.ScopeID != scope.PersonalID(user)) ||
		s.Queue == nil ||
		(kind != "image" &&
			kind != "video" &&
			kind != "audio") ||
		in.CanvasID != "" ||
		len(in.InputVideoAssetIDs) > 0 ||
		(kind != "image" &&
			len(in.InputAssetIDs) > 0) {
		return Task{}, ErrInvalid
	}
	return s.createTx(ctx, tx, sqlTx, user, in, kind)
}

// CreateAgentCanvasTaskTx binds the accepted task to a saved canvas node in the same transaction.
func (s *Service) CreateAgentCanvasTaskTx(ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx,
	user string, in Input, kind string, internalReferences ...[]string) (Task, error) {
	if len(internalReferences) > 1 {
		return Task{}, ErrInvalid
	}
	if len(internalReferences) == 1 {
		if len(internalReferences[0]) > 0 && kind != "image" {
			return Task{}, ErrInvalid
		}
		in.agentReferenceAssetIDs = append([]string{}, internalReferences[0]...)
	}
	if (kind != "image" &&
		kind != "video" &&
		kind != "audio") ||
		s.Queue == nil ||
		s.Canvases == nil ||
		!validID(in.CanvasID) ||
		len(in.InputVideoAssetIDs) != 0 {
		return Task{}, ErrInvalid
	}

	p, err := s.Canvases.Context(tx, user, in.CanvasID, scope.Read)
	if err != nil {
		return Task{}, err
	}
	if p.Kind != "personal" {
		return Task{}, scope.ErrFeatureUnavailable
	}
	return s.createTx(ctx, tx, sqlTx, user, in, kind)
}
func (s *Service) createTx(
	ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, user string, in Input, kind string,
) (Task, error) {
	if err := validateMediaContext(in, kind); err != nil {
		return Task{}, err
	}
	if err := normalizeGenerationInput(&in); err != nil {
		return Task{}, err
	}
	raw, e := json.Marshal(in)
	if e != nil {
		return Task{}, ErrInvalid
	}
	sum := sha256.Sum256(generationHashBytes(in, raw))
	hash := hex.EncodeToString(sum[:])
	if in.voicePreview {
		hash = in.voicePreviewHash
	}

	scopeID, err := s.lockTaskScope(tx, user, in)
	if err != nil {
		return Task{}, err
	}
	var task Task
	found := tx.First(&task, "user_id = ? AND request_id = ?", user, in.RequestID).Error
	switch {
	case found == nil:
		if task.ScopeID != scopeID || task.RequestHash != hash || task.Kind != kind {
			return Task{}, ErrConflict
		}
	case errors.Is(found, gorm.ErrRecordNotFound):
		task = Task{UserID: user, ScopeID: scopeID, RequestHash: hash, Kind: kind}
		if err := s.createNewTaskTx(ctx, tx, sqlTx, &task, in); err != nil {
			return Task{}, err
		}
	default:
		return Task{}, found
	}
	task.Parameters = in.Parameters
	task.InputAssetIDs = in.InputAssetIDs
	task.InputVideoAssetIDs = in.InputVideoAssetIDs
	task.InputAudioAssetIDs = in.InputAudioAssetIDs
	return task, nil
}

func (s *Service) lockTaskScope(tx *gorm.DB, user string, in Input) (string, error) {
	if e := platform.LockUser(tx, user); e != nil {
		return "", e
	}
	if e := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 71))", user).Error; e != nil {
		return "", e
	}
	scopeID := in.ScopeID
	if in.CanvasID != "" {
		p, err := s.Canvases.Context(tx, user, in.CanvasID, scope.Read)
		if err != nil {
			return "", err
		}
		if scopeID != "" && scopeID != p.ID {
			return "", ErrConflict
		}
		scopeID = p.ID
	} else if scopeID == "" {
		scopeID = scope.PersonalID(user)
	}
	if scopeID == scope.PersonalID(user) {
		if err := scope.EnsurePersonal(tx, user); err != nil {
			return "", err
		}
	}
	if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
		return "", err
	}
	return scopeID, nil
}

// Only a new request takes write locks, reserves credits and inserts a job.
func (s *Service) createNewTaskTx(ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, task *Task, in Input) error {
	user, scopeID, kind := task.UserID, task.ScopeID, task.Kind
	if _, err := scope.Resolve(tx, user, scopeID, scope.Write); err != nil {
		return err
	}
	if err := scope.LockResources(tx, scopeID); err != nil {
		return err
	}
	var cloneRequests int64
	if e := tx.Model(&Voice{}).Where("user_id=? AND request_id=?", user, in.RequestID).
		Count(&cloneRequests).Error; e != nil {
		return e
	}
	if cloneRequests > 0 {
		return ErrConflict
	}
	setting, e := platform.Read(tx)
	if e != nil {
		return e
	}
	policy := setting.Policy
	if e = platform.Rate(tx, user, "task-create", policy.Request.TaskCreatePerMinute); e != nil {
		return e
	}
	repaint, nodePrompt, e := s.resolveTaskCanvas(tx, user, scopeID, kind, &in)
	if e != nil {
		return e
	}
	task.CanvasNodePrompt = nodePrompt
	if err := checkTaskCapacity(tx, user, scopeID, policy); err != nil {
		return err
	}
	// Share the configuration write lock until validation, the frozen snapshot and enqueue commit.
	if e := tx.Exec("SELECT pg_advisory_xact_lock(?)", int64(749082353)).Error; e != nil {
		return e
	}
	resolved, err := s.resolveTaskModel(sales.WithActor(ctx, user), tx, scopeID, kind, in)
	if err != nil {
		return err
	}
	operation, err := s.freezeTask(tx, task, in, policy, resolved, repaint)
	if err != nil {
		return err
	}
	if e := tx.Create(task).Error; e != nil {
		return e
	}
	if err := s.beginMediaBillingTx(tx, *task, in, operation, resolved.Protocol, resolved.Route); err != nil {
		return err
	}

	if err := reserveTaskOutputs(tx, *task, in, operation, policy); err != nil {
		return err
	}
	if in.CanvasID != "" {
		if e := s.Canvases.BindTask(tx, in.CanvasID, in.NodeID, task.ID); e != nil {
			return e
		}
	}
	_, e = s.Queue.InsertTx(ctx, sqlTx, Args{TaskID: task.ID}, &river.InsertOpts{Queue: "images", MaxAttempts: 1000})
	return e
}

func (s *Service) resolveTaskCanvas(
	tx *gorm.DB, user, scopeID, kind string, in *Input,
) (*repaintSnapshot, *string, error) {
	if in.CanvasID == "" {
		return nil, nil, nil
	}
	resolved, e := s.Canvases.Execution(tx,
		user,
		in.CanvasID,
		in.NodeID,
		in.CanvasRevision,
		canvas.Access{SessionID: in.SessionID,
			Generation:    in.LeaseGeneration,
			Collaboration: in.Collaboration})
	if e != nil {
		return nil, nil, e
	}
	var repaint *repaintSnapshot
	// A saved repaint from before recipe IDs can still be submitted by either client generation.
	if resolved.Repaint != nil && resolved.ImageRecipe == nil &&
		in.ImageRecipe != nil && in.ImageRecipe.ID == "repaint" {
		resolved.ImageRecipe = &imagetools.Recipe{ID: "repaint"}
		resolved.Prompt = resolved.ImageRecipe.Mark(resolved.RepaintUserPrompt)
	}
	if !matchesCanvasInput(*in, kind, resolved) {
		return nil, nil, canvas.ErrConflict
	}
	if in.Prompt != resolved.Prompt {
		in.Prompt = resolved.Prompt
		if len([]rune(in.Prompt)) > 10000 {
			return nil, nil, ErrInvalid
		}
	}
	if resolved.Repaint != nil {
		repaint, e = freezeRepaint(tx, scopeID, *resolved.Repaint)
		if e != nil {
			return nil, nil, e
		}
	}
	return repaint, &resolved.NodePrompt, nil
}

func matchesCanvasInput(in Input, kind string, resolved canvas.ExecutionInput) bool {
	return reflect.DeepEqual(in.ImageRecipe, resolved.ImageRecipe) && in.VoiceID == resolved.VoiceID &&
		in.AudioMode == resolved.AudioMode &&
		kind == resolved.Kind &&
		reflect.DeepEqual(in.ImageOperation, resolved.ImageOperation) &&
		in.ModelID == resolved.ModelID &&
		in.TemplateRevision == resolved.TemplateRevision &&
		resolved.MatchesPrompt(in.Prompt) &&
		reflect.DeepEqual(in.Parameters, resolved.Parameters) &&
		reflect.DeepEqual(in.InputAssetIDs,
			mergeAgentReferences(resolved.InputAssetIDs, in.agentReferenceAssetIDs)) &&
		in.VideoMode == resolved.VideoMode && in.VideoEffectID == resolved.VideoEffectID &&
		in.DraftAssetID == resolved.DraftAssetID &&
		equalVideoIDs(in.InputAudioAssetIDs, resolved.InputAudioAssetIDs) &&
		equalVideoIDs(in.InputVideoAssetIDs, resolved.InputVideoAssetIDs)
}

func checkTaskCapacity(tx *gorm.DB, user, scopeID string, policy platform.Policy) error {
	var count int64
	if e := tx.Model(&Task{}).Where("scope_id = ? AND status IN ?", scopeID, active).Count(&count).Error; e != nil {
		return e
	}
	var clones int64
	if e := tx.Model(&Voice{}).Where("user_id=? AND ?=? AND status IN ?",
		user,
		scopeID,
		scope.PersonalID(user),
		[]string{"queued",
			"uploading",
			"cloning"}).Count(&clones).Error; e != nil {
		return e
	}
	if count+clones >= int64(policy.Task.ActiveMedia) {
		return ErrBusy
	}
	return nil
}

func (s *Service) freezeTask(tx *gorm.DB, task *Task, in Input, policy platform.Policy,
	resolved storefront.Execution, repaint *repaintSnapshot,
) (*imageOperationSnapshot, error) {
	user, scopeID, kind := task.UserID, task.ScopeID, task.Kind
	effectivePrompt, e := canvasImagePrompt(in, kind, resolved)
	if e != nil {
		return nil, e
	}
	operation, err := freezeImageOperation(tx, scopeID, in.ImageOperation, resolved.Protocol)
	if err != nil {
		return nil, err
	}
	if err := s.validateReferenceAssets(tx, scopeID, in, resolved); err != nil {
		return nil, err
	}
	id := newID()
	runtime := snapshot(resolved.Runtime)
	var voice *Voice
	if kind == "audio" && in.AudioMode == "tts" {
		voice, e = s.resolveVoice(tx, user, in.VoiceID, resolved, in.Parameters)
		if e != nil {
			return nil, e
		}
		if voice != nil {
			if scopeID != scope.PersonalID(user) && voice.UserID != nil {
				return nil, scope.ErrFeatureUnavailable
			}
			runtime.VoiceKey = voice.ProviderKey
		}
	}
	runtime.ImagePrompt = effectivePrompt
	if in.ImageRecipe != nil {
		runtime.ImageOutput = in.ImageRecipe.Output
		if in.ImageRecipe.ID == "emotion" {
			runtime.Emotion = &emotionSnapshot{SourceID: in.InputAssetIDs[0], Faces: in.ImageRecipe.Faces}
		}
	}
	runtime.Policy = &policy
	profile, e := s.Storage.ActiveProfile(tx)
	if e != nil {
		return nil, e
	}
	runtime.Repaint = repaint
	runtime.ImageOperation = operation
	runtime.Protocol = resolved.Protocol
	runtime.InputBaseURL = s.InputBaseURL
	runtime.Route = resolved.Route
	switch {
	case in.VideoMode == "":
		runtime.Alternatives, e = s.freezeAlternatives(tx, scopeID, kind, in, runtime, resolved.Alternatives)
	case in.toolVideo:
		e = freezeToolVideoMode(in, resolved, &runtime)
	default:
		e = s.freezeVideoMode(tx, scopeID, in, resolved, &runtime)
	}
	if e != nil {
		return nil, e
	}
	sealed, e := s.Models.SealExecution(id, runtime)
	if e != nil {
		return nil, e
	}
	*task = Task{
		CanvasNodePrompt: task.CanvasNodePrompt,
		DigitalHuman:     in.avatar, Retake: in.retake,
		Source: generationSource(in), BillingProtocol: 1, ScopeID: scopeID, AudioMode: in.AudioMode,
		Synchronous:      resolved.Protocol.SynchronousImage(),
		NewAPIReceipts:   resolved.Runtime.NewAPIReceipts,
		StorageProfileID: profile, Kind: kind, ID: id, UserID: user, RequestID: in.RequestID,
		RequestHash: task.RequestHash, NodeID: in.NodeID, ModelID: in.ModelID, ConnectionID: resolved.ConnectionID,
		ModelName: resolved.Model.Name, TemplateRevision: resolved.Model.Revision,
		UpstreamModel: resolved.UpstreamModel, Prompt: in.Prompt,
		EncryptedRuntime: sealed,
		Status:           "queued",
	}

	if voice != nil {
		task.VoiceID = &voice.ID
	}
	setTaskInput(task, in)
	return operation, nil
}

func setTaskInput(task *Task, in Input) {
	params, _ := json.Marshal(in.Parameters)
	assets, _ := json.Marshal(in.InputAssetIDs)
	videos := "[]"
	if len(in.InputVideoAssetIDs) > 0 {
		raw, _ := json.Marshal(in.InputVideoAssetIDs)
		videos = string(raw)
	}
	var audio string
	if len(in.InputAudioAssetIDs) > 0 {
		raw, _ := json.Marshal(in.InputAudioAssetIDs)
		audio = string(raw)
	}
	task.ParametersJSON = string(params)
	task.InputAssetsJSON, task.InputVideosJSON, task.InputAudioJSON = string(assets), videos, audio
	freezeToolStyle(task, in)
	task.VoicePreview = in.voicePreview
	opJSON, _ := json.Marshal(in.ImageOperation)
	task.ImageOperationJSON = string(opJSON)
	if in.CanvasID != "" {
		task.CanvasID = &in.CanvasID
	}
	if in.LegacyBilling {
		task.BillingProtocol = 0
	}
}

func reserveTaskOutputs(
	tx *gorm.DB, task Task, in Input, operation *imageOperationSnapshot, policy platform.Policy,
) error {
	user, scopeID, kind := task.UserID, task.ScopeID, task.Kind
	outputs := 1
	if operation != nil && (operation.Input.Kind == "cutout" || operation.Input.Kind == "layers") {
		outputs = 17
	}

	if kind == "audio" {
		if in.AudioMode != "tts" {
			outputs = 17
		}
		return platform.ReserveSizedOutputs(tx,
			user,
			task.ID,
			policy.Resource,
			32*1024*1024,
			outputs,
			scopeID)
	}
	return platform.ReserveOutputs(tx, user, task.ID, policy.Resource, kind == "video", outputs, scopeID)
}

func readTaskInput(t *Task) error {
	if json.Unmarshal([]byte(t.ParametersJSON), &t.Parameters) != nil ||
		json.Unmarshal([]byte(t.InputAssetsJSON), &t.InputAssetIDs) != nil ||
		t.InputVideosJSON != "" && json.Unmarshal([]byte(t.InputVideosJSON), &t.InputVideoAssetIDs) != nil ||
		t.InputAudioJSON != "" && json.Unmarshal([]byte(t.InputAudioJSON), &t.InputAudioAssetIDs) != nil {
		return errors.New("invalid_stored_task")
	}
	return nil
}

func (s *Service) views(tx *gorm.DB, user string, tasks []Task) ([]Task, error) {
	if e := projectTaskBilling(tx, tasks); e != nil {
		return nil, e
	}
	ids := make([]string, 0, len(tasks))
	for _, t := range tasks {
		ids = append(ids, t.ID)
	}
	if err := s.projectMediaActions(tx, user, tasks, ids); err != nil {
		return nil, err
	}
	assets := []Asset{}
	externalIDs := []string{}
	if len(ids) > 0 {
		if e := tx.Table("agent_media_requests m").Select("m.generation_task_id").
			Joins("JOIN agent_runs r ON r.id=m.run_id").
			Where("m.user_id = ? AND m.generation_task_id IN ? AND r.execution_source = 'connector'",
				user,
				ids).Scan(&externalIDs).Error; e != nil {
			return nil, e
		}
		if e := tx.Where("task_id IN ?", ids).Find(&assets).Error; e != nil {
			return nil, e
		}
	}
	audioByTask, audioErr := s.audioOutputs(tx, ids)
	if audioErr != nil {
		return nil, audioErr
	}
	outputsByTask, err := s.taskOutputs(tx, ids, assets)
	if err != nil {
		return nil, err
	}
	byTask := map[string]Asset{}
	for _, asset := range assets {
		asset.URL = "/api/v1/image-assets/" + asset.ID
		byTask[asset.TaskID] = asset
	}
	for i := range tasks {
		tasks[i].CanReconcile = toolTaskCanReconcile(tasks[i])
		for _, id := range externalIDs {
			if tasks[i].ID == id {
				tasks[i].CanvasWriteOwner = "server"
				break
			}
		}
		if tasks[i].Kind == "audio" && tasks[i].Status == "succeeded" {
			tasks[i].AudioOutputs = audioByTask[tasks[i].ID]
			if len(tasks[i].AudioOutputs) > 0 {
				a := tasks[i].AudioOutputs[0].Asset
				tasks[i].Result = &a
			}
		}
		if err := readTaskImageSnapshots(&tasks[i]); err != nil {
			return nil, err
		}
		if err := readTaskInput(&tasks[i]); err != nil {
			return nil, err
		}
		if tasks[i].Kind == "video" && tasks[i].Status == "succeeded" {
			var video Asset
			if e := tx.Table("video_assets").Where("task_id = ? AND scope_id = ?",
				tasks[i].ID,
				tasks[i].ScopeID).Take(&video).Error; e != nil {
				return nil, e
			}
			video.URL = "/api/v1/video-assets/" + video.ID
			tasks[i].Result = &video
		}
		if a, ok := byTask[tasks[i].ID]; ok && tasks[i].Status == "succeeded" {
			tasks[i].Result = &a
		}
		if tasks[i].Kind == "image" && tasks[i].Status == "succeeded" {
			outputs := outputsByTask[tasks[i].ID]
			tasks[i].Outputs = outputs
			if len(outputs) > 0 {
				tasks[i].Result = &outputs[0].Asset
				if tasks[i].ImageOperation != nil && tasks[i].ImageOperation.Kind == "cutout" {
					for _, output := range outputs {
						if output.Role == "foreground" {
							a := output.Asset
							tasks[i].Result = &a
							break
						}
					}
				}
			}
		}
	}
	return tasks, nil
}
func (s *Service) Get(ctx context.Context, user, id string) (Task, error) {
	var out Task
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		out, err = s.GetTx(tx, user, id)
		return err
	})
	return out, err
}

// GetTx reads the authorized task and its receipts in the caller's snapshot.
func (s *Service) GetTx(tx *gorm.DB, user, id string) (Task, error) {
	var out Task
	if !validID(id) {
		return out, ErrNotFound
	}
	p, err := scope.Resource(tx, user, "image_tasks", id, scope.Read)
	if errors.Is(err, scope.ErrNotFound) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	var t Task
	if err = tx.First(&t, "id=? AND scope_id=?", id, p.ID).Error; err != nil {
		return out, err
	}
	values, err := s.views(tx, user, []Task{t})
	if err != nil {
		return out, err
	}
	return values[0], nil
}
func (s *Service) List(ctx context.Context, user string, ids []string, scopeIDs ...string) ([]Task, error) {
	return s.list(ctx, user, ids, "image", scopeIDs...)
}
func (s *Service) ListAudio(ctx context.Context, user string, ids []string, scopeIDs ...string) ([]Task, error) {
	return s.list(ctx, user, ids, "audio", scopeIDs...)
}
func (s *Service) ListVideo(ctx context.Context, user string, ids []string, scopeIDs ...string) ([]Task, error) {
	return s.list(ctx, user, ids, "video", scopeIDs...)
}
func (s *Service) list(ctx context.Context, user string, ids []string, kind string, scopeIDs ...string) ([]Task, error) {
	if len(ids) > 50 || len(scopeIDs) > 1 {
		return nil, ErrInvalid
	}
	for _, id := range ids {
		if !validID(id) {
			return nil, ErrInvalid
		}
	}
	scopeID := scope.PersonalID(user)
	if len(scopeIDs) > 0 {
		scopeID = scopeIDs[0]
	}
	rows := []Task{}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if scopeID == scope.PersonalID(user) {
			if err := scope.EnsurePersonal(tx, user); err != nil {
				return err
			}
		}
		if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
			return err
		}
		q := tx.Where("scope_id=? AND kind=? AND source=''", scopeID, kind).Order("created_at DESC,id DESC")
		if len(ids) > 0 {
			q = q.Where("id IN ?", ids)
		}
		if err := q.Limit(50).Find(&rows).Error; err != nil {
			return err
		}
		var err error
		rows, err = s.views(tx, user, rows)
		return err
	})
	return rows, err
}
func (s *Service) readAsset(ctx context.Context, user, kind, id string) (Asset, error) {
	var out Asset
	if !validID(id) {
		return out, ErrNotFound
	}
	table := kind + "_assets"
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		p, err := scope.Resource(tx, user, table, id, scope.Read)
		if errors.Is(err, scope.ErrNotFound) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		return tx.Table(table).Where("id=? AND scope_id=?", id, p.ID).Take(&out).Error
	})
	return out, err
}
func (s *Service) Asset(ctx context.Context, user, id string) (Asset, error) {
	return s.readAsset(ctx, user, "image", id)
}
func (s *Service) VideoAsset(ctx context.Context, user, id string) (Asset, error) {
	return s.readAsset(ctx, user, "video", id)
}

// Frozen inputs belong to an already accepted job. Worker/provider reads do not
// depend on the creator's continuing membership, but can only read its scope.
func (s *Service) frozenAsset(ctx context.Context, scopeID, kind, id string) (Asset, error) {
	var a Asset
	if !validID(id) || (kind != "image" && kind != "video" && kind != "audio") {
		return a, ErrNotFound
	}
	err := s.DB.ORM.WithContext(ctx).Table(kind+"_assets").Where("id=? AND scope_id=?", id, scopeID).Take(&a).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = ErrNotFound
	}
	return a, err
}

func (s *Service) validateReferenceAssets(tx *gorm.DB, scopeID string, in Input, resolved storefront.Execution) error {
	if err := s.validateVideoInputs(tx, scopeID, in, resolved); err != nil {
		return err
	}

	var total, inputPixels int64
	var base Asset
	mask := resolved.Protocol.OpenAIImage && in.Parameters["useMask"] == true
	if mask && len(in.InputAssetIDs) < 2 {
		return ErrInvalid
	}
	for index, id := range in.InputAssetIDs {
		var asset Asset
		if e := tx.First(&asset, "id = ? AND scope_id = ?", id, scopeID).Error; e != nil {
			return ErrInvalid
		}
		if index == 0 {
			base = asset
		}
		if mask && index == len(in.InputAssetIDs)-1 &&
			(asset.ContentType != "image/png" || asset.Width != base.Width || asset.Height != base.Height) {
			return ErrInvalid
		}
		if e := resolved.ValidateImage(asset.Width, asset.Height, asset.ByteSize); e != nil {
			return e
		}
		if resolved.Protocol.UploadImages && asset.ByteSize > 20*1024*1024 {
			return ErrInvalid
		}
		inputPixels += int64(asset.Width) * int64(asset.Height)
		total += asset.ByteSize
	}
	if strings.HasPrefix(resolved.UpstreamModel, "flux-2-") {
		resolution, _ := in.Parameters["resolution"].(string)
		pixels := map[string]int64{"1MP": 1,
			"2MP": 2,
			"3MP": 3,
			"4MP": 4}[resolution] * 1048576
		if inputPixels+pixels > 9*1048576 {
			return ErrInvalid
		}
	}
	if total > 30*1024*1024 {
		return ErrInvalid
	}

	return nil
}

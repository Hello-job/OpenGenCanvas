package agent

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/scope"
)

type MediaSelection struct {
	ID              string           `json:"id"`
	Revision        string           `json:"revision"`
	ImageParameters *ImageParameters `json:"imageParameters,omitempty"`
}
type MediaOptions struct {
	SkillStyleID     string               `json:"skillStyleId,omitempty"`
	ReasoningEffort  string               `json:"reasoningEffort,omitempty"`
	Followup         *MediaFollowup       `json:"followup,omitempty"`
	PermissionMode   string               `json:"permissionMode"`
	Image            *MediaSelection      `json:"image,omitempty"`
	Video            *MediaSelection      `json:"video,omitempty"`
	ImageModels      *[]MediaSelection    `json:"imageModels,omitempty"`
	AudioModels      *[]MediaSelection    `json:"audioModels,omitempty"`
	VideoModels      *[]MediaSelection    `json:"videoModels,omitempty"`
	ReferenceImageID string               `json:"referenceImageId,omitempty"`
	Canvas           *canvas.AgentPlan    `json:"canvas,omitempty"`
	Context          *canvas.AgentContext `json:"context,omitempty"`
}
type MediaRequest struct {
	CrewRunID              *string          `json:"crewRunId,omitempty"`
	CrewAgentID            string           `json:"crewAgentId,omitempty" gorm:"->;-:migration"`
	StyleReferenceAssetIDs []string         `json:"styleReferenceAssetIds,omitempty" gorm:"-"`
	AudioMode              string           `json:"audioMode,omitempty"`
	VoiceID                string           `json:"voiceId,omitempty"`
	ID                     string           `json:"id" gorm:"primaryKey"`
	RunID                  string           `json:"runId"`
	SessionID              string           `json:"sessionId"`
	UserID                 string           `json:"-"`
	StepID                 int64            `json:"stepId"`
	Kind                   string           `json:"kind"`
	ModelID                string           `json:"modelId"`
	ModelRevision          string           `json:"modelRevision"`
	ModelName              string           `json:"modelName"`
	Prompt                 string           `json:"prompt"`
	Parameters             map[string]any   `json:"parameters" gorm:"serializer:json;type:jsonb"`
	PermissionMode         string           `json:"permissionMode"`
	Status                 string           `json:"status"`
	Revision               int64            `json:"revision"`
	GenerationTaskID       *string          `json:"generationTaskId"`
	CanvasID               *string          `json:"canvasId,omitempty"`
	CanvasNodeID           *string          `json:"canvasNodeId,omitempty"`
	CanvasOperationID      *string          `json:"canvasOperationId,omitempty"`
	InputAssetIDs          []string         `json:"inputAssetIds" gorm:"serializer:json;type:jsonb"`
	Generation             *generation.Task `json:"generation,omitempty" gorm:"-"`
	ImageAcceptance        *ImageAcceptance `json:"imageAcceptance,omitempty" gorm:"serializer:json;type:jsonb"`
	CanvasResultState      string           `json:"canvasResultState,omitempty" gorm:"-"`
	CreatedAt              time.Time        `json:"createdAt"`
	UpdatedAt              time.Time        `json:"updatedAt"`
}

func (MediaRequest) TableName() string { return "agent_media_requests" }

type MediaDecision struct {
	Revision int64 `json:"revision"`
	Approve  bool  `json:"approve"`
}

func (s *Service) mediaOptions(ctx context.Context, tx *gorm.DB, user string, in Input) (MediaOptions, error) {
	ctx = sales.WithActor(ctx, user)
	options := MediaOptions{PermissionMode: "manual"}
	if in.MediaOptions != nil {
		options = *in.MediaOptions
	}
	matchSkill := in.SkillID != "" && in.isConversation() && s.Media != nil && s.Media.Queue != nil
	autoImage := matchSkill && options.allowsSkillDefaults("image")
	if err := options.validateMediaReference(tx, user, autoImage); err != nil {
		return options, err
	}
	if err := s.validateMediaContext(ctx, tx, user, options); err != nil {
		return options, err
	}
	if !autoImage && !(matchSkill && options.allowsSkillDefaults("video")) &&
		len(options.selections("image"))+len(options.selections("video"))+len(options.selections("audio")) == 0 {
		return options, nil
	}
	if s.Media == nil || s.Media.Queue == nil {
		return options, ErrUnavailable
	}
	store := s.Models.WithDB(tx)
	list := store.AgentMediaCatalog
	hasInputImages := options.ReferenceImageID != "" || options.SkillStyleID != ""
	for _, part := range in.Parts {
		hasInputImages = hasInputImages || part.Type == "image"
	}
	if options.Context != nil || options.ReferenceImageID != "" || (autoImage && hasInputImages) {
		list = store.Public
	}
	catalog, e := list(ctx)
	if e != nil {
		return options, e
	}
	if matchSkill {
		options.addSkillCandidates(catalog)
	}
	if options.ReferenceImageID != "" && len(options.selections("image")) == 0 {
		return options, ErrInvalid
	}
	if err := options.validateMediaSelections(catalog); err != nil {
		return options, err
	}
	if !autoImage {
		if e := freezeImageSelections(&options, catalog); e != nil {
			return options, e
		}
	}
	return options, s.validateCanvasPlan(tx, user, options)
}

func (s *Service) validateCanvasPlan(tx *gorm.DB, user string, options MediaOptions) error {
	if options.Canvas == nil {
		return nil
	}
	if options.ReferenceImageID == "" || options.Image == nil || s.Media == nil || s.Media.Canvases == nil {
		return ErrInvalid
	}
	return s.Media.Canvases.ValidateAgentPlan(tx, user, *options.Canvas,
		options.ReferenceImageID, options.Image.ID, options.Image.Revision)
}

func (options MediaOptions) validateMediaReference(tx *gorm.DB, user string, autoImage bool) error {
	if options.PermissionMode != "manual" && options.PermissionMode != "automatic" {
		return ErrInvalid
	}
	if options.ReferenceImageID != "" {
		if !validID(options.ReferenceImageID) || (!autoImage && len(options.selections("image")) == 0) {
			return ErrInvalid
		}
		var count int64
		if e := tx.Table("image_assets").Where("id = ? AND scope_id = ?",
			options.ReferenceImageID,
			scope.PersonalID(user)).Count(&count).Error; e != nil {
			return e
		}
		if count != 1 {
			return ErrInvalid
		}
	}
	return nil
}

func (s *Service) validateMediaContext(ctx context.Context, tx *gorm.DB, user string, options MediaOptions) error {
	if options.Context != nil && options.Canvas != nil {
		return ErrInvalid
	}
	if options.Context != nil {
		if s.Media == nil || s.Media.Canvases == nil || len(options.Context.SelectedNodeIDs) > 100 {
			return ErrInvalid
		}
		if err := canvas.New(tx).PersonalContext(tx, user, options.Context.CanvasID); err != nil {
			return err
		}
		doc, err := canvas.New(tx).Get(ctx, user, options.Context.CanvasID)
		if err != nil {
			return err
		}
		seen := map[string]bool{}
		for _, nodeID := range options.Context.SelectedNodeIDs {
			found := false
			for _, node := range doc.Nodes {
				if node.ID == nodeID {
					found = true
					break
				}
			}
			if !found || seen[nodeID] {
				return ErrInvalid
			}
			seen[nodeID] = true
		}
	}
	return nil
}

func (options MediaOptions) validateMediaSelections(catalog []models.PublicModel) error {
	for _, kind := range []string{"image", "video", "audio"} {
		selections := options.selections(kind)
		if len(selections) > 256 {
			return ErrInvalid
		}
		seen := map[string]bool{}
		for _, selection := range selections {
			if kind != "image" && selection.ImageParameters != nil {
				return ErrInvalid
			}
			if !validID(selection.ID) || selection.Revision == "" || len(selection.Revision) > 150 {
				return ErrInvalid
			}
			if seen[selection.ID] {
				return ErrInvalid
			}
			seen[selection.ID] = true
			if err := options.validateMediaSelection(kind, selection, catalog); err != nil {
				return err
			}
		}
	}
	return nil
}

func mediaDefinitions() []toolDefinition {
	parameters := object(map[string]any{
		"modelId": map[string]any{"type": "string", "description": "Selected ID from list_available_models.media"},
		"kind":    map[string]any{"type": "string", "enum": []string{"image", "video", "audio"}},
		"name": map[string]any{
			"type": "string", "maxLength": 200,
			"description": "Concise output purpose, e.g. 正面主图 or 开箱结构图; names a " +
				"new canvas node only",
		},
		"prompt": map[string]any{"type": "string", "minLength": 1, "maxLength": 4000},
		"voiceId": map[string]any{"type": "string",
			"description": "Optional owned voice ID from list_audio_voices, audio TTS only"},

		"nodeId": map[string]any{"type": "string"},
		"referenceNodeIds": map[string]any{
			"type": "array", "maxItems": 4, "items": map[string]any{"type": "string"},
		},
		"parameters": map[string]any{
			"type": "object", "additionalProperties": map[string]any{"type": []string{"string", "number", "boolean"}},
		},
	}, "kind", "prompt")
	return []toolDefinition{
		{
			"generate_media", "生成媒体",
			"Request one image, video or audio using an eligible run candidate. Use " +
				"list_available_models only when selection or requested parameters need a capability lookup. " +
				"Pass modelId when multiple models are selected; only selected IDs are " +
				"permitted. " +
				"Respect locked image ratio and resolution when present. " +
				"Omit locked parameters. The server applies them to new and existing image nodes. " +
				"For models with imageRatios, set parameters.ratio for each new image " +
				"(optional parameters.resolution), or supply parameters.size in WIDTHxHEIGHT pixels. " +
				"Set name to the image purpose or shot title when creating an output; " +
				"existing node names are preserved. " +
				"Include name on EVERY batch item, not just the first image. " +
				"Manual mode asks for approval; automatic mode submits after canvas " +
				"preparation. " +
				"The tool waits durably for generation, archival and canvas saving; " +
				"complete=true confirms completion. " +
				"Never retry an unknown outcome, regenerate a submitted task or " +
				"repeatedly request the same output. " +
				"The server enforces the run media budget. On a canvas read " +
				"canvas_get_state first. " +
				"The server places new outputs without collisions or moving existing " +
				"nodes; do not guess coordinates. " +
				"New products append right of saved content; referenced products append " +
				"right of their existing branch. Batches form compact grids of up to three columns. " +
				"Omit nodeId for one new output, or use a real empty media node and " +
				"its configuration. " +
				"referenceNodeIds explicitly selects saved image references; omitted " +
				"uses selected/uploaded images " +
				"for new outputs or incoming images for an existing target. [] means " +
				"no references. " +
				"No pixel inspection. Canvas preparation saves before generation. " +
				"Honor user count and budget.",
			parameters,
		},
		{
			"get_media_result", "读取生成结果",
			"Read a media request from this session. Pending approval, queued jobs " +
				"and unknown results are not success. " +
				"Never poll in a loop; the UI updates independently.",
			object(map[string]any{
				"requestId": map[string]any{"type": "string", "minLength": 36, "maxLength": 36},
			}, "requestId"),
		},
		{
			"generate_media_batch", "批量生成媒体",
			"Generate independent outputs together, one item per image with its " +
				"own name, prompt and planned parameters.ratio or exact parameters.size for models with imageRatios. " +
				"All items are prepared atomically, share one manual approval and run " +
				"concurrently within limits. " +
				"Returns after every item settles and canvas results save. Never " +
				"regenerate successful or uncertain items. " +
				"Dependent outputs use a separate call after their inputs are ready. " +
				"Each item follows generate_media rules.",
			object(map[string]any{
				"items": map[string]any{"type": "array", "minItems": 2, "maxItems": 16, "items": parameters},
			}, "items"),
		},
	}
}
func (s *Service) mediaTool(tx *gorm.DB, r *Run, step *Step, name string, args json.RawMessage) (any, string, error) {
	if s.Media == nil || s.Media.Queue == nil {
		return nil, "media_unavailable", nil
	}
	if name == "get_media_result" {
		var in struct {
			RequestID string `json:"requestId"`
		}
		if decodeArgs(args, &in) != nil || !validID(in.RequestID) {
			return nil, "invalid_tool_arguments", nil
		}
		var req MediaRequest
		if e := tx.Where("id = ? AND session_id = ? AND user_id = ?",
			in.RequestID,
			r.SessionID,
			r.UserID).First(&req).Error; e != nil {
			if errors.Is(e, gorm.ErrRecordNotFound) {
				return nil, "media_not_found", nil
			}
			return nil, "", e
		}
		if req.GenerationTaskID != nil {
			task, e := s.Media.GetTx(tx, r.UserID, *req.GenerationTaskID)
			if e != nil {
				return nil, "", e
			}
			req.Generation = &task
		}
		return req, "", nil
	}
	return s.proposeMedia(tx, r, step, args, nil)
}

type mediaToolInput struct {
	CrewLead         string         `json:"crewLead"`
	VoiceID          string         `json:"voiceId"`
	ModelID          string         `json:"modelId"`
	Name             string         `json:"name"`
	Kind             string         `json:"kind"`
	Prompt           string         `json:"prompt"`
	Parameters       map[string]any `json:"parameters"`
	NodeID           string         `json:"nodeId"`
	ReferenceNodeIDs *[]string      `json:"referenceNodeIds"`
}

func (in mediaToolInput) valid() bool {
	return (in.Kind == "image" || in.Kind == "video" || in.Kind == "audio") && strings.TrimSpace(in.Prompt) != "" &&
		len([]rune(in.Prompt)) <= 4000 && len([]rune(strings.TrimSpace(in.Name))) <= 200 &&
		!strings.ContainsRune(in.Name, 0) && (in.VoiceID == "" || (in.Kind == "audio" && validID(in.VoiceID)))
}

func selectRunMediaModel(
	r *Run, in *mediaToolInput, catalog []models.PublicModel, selections []MediaSelection, images int,
) (*MediaSelection, string) {
	if in.ModelID == "" && len(selections) > 1 && r.SkillID != "" &&
		r.ExecutionSource != "connector" && in.Kind != "audio" {
		in.ModelID = matchSkillModel(catalog, r.MediaOptions, *in, images)
		if in.ModelID == "" {
			return nil, "invalid_media_configuration"
		}
	}
	for i := range selections {
		if in.ModelID == selections[i].ID || (in.ModelID == "" && len(selections) == 1) {
			return &selections[i], ""
		}
	}
	if in.ModelID == "" {
		return nil, "media_model_choice_required"
	}
	return nil, "media_model_not_selected"
}

func (s *Service) proposeMedia(tx *gorm.DB, r *Run, step *Step, args json.RawMessage, preparation *mediaPreparation) (any, string, error) {
	in, source, code, err := s.resolveMediaProposal(tx, *r, step.ID, args, preparation)
	if code != "" || err != nil {
		return nil, code, err
	}
	var crew imageCrew
	if preparation != nil {
		crew = preparation.crew
	} else if in.Kind == "image" {
		crew, err = s.imageCrewForRun(tx, *r)
		if err != nil {
			return nil, "", err
		}
	}
	lead, code := crew.compose(&in)
	if code != "" {
		return nil, code, nil
	}
	if code, err := s.applyMediaFollowup(tx, r, source, &in, preparation); code != "" || err != nil {
		return nil, code, err
	}
	inputImages, inputErr := runPromptImages(tx, *r)
	if inputErr != nil {
		return nil, "", inputErr
	}
	standaloneReferences := []string{}
	for _, image := range inputImages {
		standaloneReferences = append(standaloneReferences, image.AssetID)
	}
	if len(standaloneReferences) == 0 && r.MediaOptions.ReferenceImageID != "" {
		standaloneReferences = append(standaloneReferences, r.MediaOptions.ReferenceImageID)
	}
	if r.MediaOptions.Context == nil && in.Kind == "video" && len(standaloneReferences) > 0 {
		return nil, "reference_images_require_canvas", nil
	}
	if source != nil {
		standaloneReferences = append([]string{}, source.InputAssetIDs...)
	}
	style, err := s.runSkillStyle(*r)
	if err != nil {
		return nil, "", err
	}
	if in.Kind != "image" {
		style = nil
	}
	standaloneReferences = appendStyleAssets(standaloneReferences, style)
	var doc canvas.Document
	var target *canvas.Node
	references := []canvas.Node{}
	newReferenceNodes := []canvas.Node{}
	if r.MediaOptions.Context != nil {
		var err error
		if preparation != nil && preparation.document != nil {
			doc = *preparation.document
		} else {
			doc, err = s.canvasDocument(tx, *r)
		}
		if err != nil {
			return nil, "", err
		}
		if source != nil {
			ids := []string{}
			for _, assetID := range withoutStyleAssets(source.InputAssetIDs, style) {
				found := false
				for _, node := range doc.Nodes {
					if node.Type == "image" && node.Data.AssetID == assetID {
						ids = append(ids, node.ID)
						found = true
						break
					}
				}
				if !found {
					return nil, "media_followup_reference_changed", nil
				}
			}
			in.ReferenceNodeIDs = &ids
		}
		if in.NodeID != "" {
			for i := range doc.Nodes {
				if doc.Nodes[i].ID == in.NodeID {
					target = &doc.Nodes[i]
					break
				}
			}
			if target == nil {
				return nil, "canvas_node_not_found", nil
			}
			if target.Type != in.Kind ||
				target.TaskID != "" ||
				target.Data.AssetID != "" ||
				target.Data.Repaint != nil {
				return nil, "canvas_node_changed", nil
			}
		}
		ids := []string{}
		if in.ReferenceNodeIDs != nil {
			ids = *in.ReferenceNodeIDs
		} else if target != nil {
			for _, edge := range doc.Edges {
				if edge.Target == target.ID {
					ids = append(ids, edge.Source)
				}
			}
		} else if len(inputImages) > 0 {
			for _, input := range inputImages {
				if input.NodeID != "" {
					ids = append(ids, input.NodeID)
				}
			}
		} else {
			ids = r.MediaOptions.Context.SelectedNodeIDs
		}
		seen := map[string]bool{}
		for _, nodeID := range ids {
			found := false
			for _, n := range doc.Nodes {
				if n.ID == nodeID {
					found = true
					if in.ReferenceNodeIDs == nil && target == nil {
						for _, input := range inputImages {
							if input.NodeID == nodeID && input.AssetID != n.Data.AssetID {
								return nil, "reference_image_changed", nil
							}
						}
					}
					if n.Type == "image" && n.Data.AssetID != "" && !seen[n.Data.AssetID] {
						references = append(references, n)
						seen[n.Data.AssetID] = true
					} else if in.ReferenceNodeIDs != nil || target != nil {
						return nil, "invalid_reference_node", nil
					}
					break
				}
			}
			if !found {
				return nil, "canvas_node_not_found", nil
			}
		}
		if in.ReferenceNodeIDs == nil && target == nil {
			for _, input := range inputImages {
				if input.NodeID != "" || seen[input.AssetID] {
					continue
				}
				var found *canvas.Node
				for i := range doc.Nodes {
					if doc.Nodes[i].Type == "image" && doc.Nodes[i].Data.AssetID == input.AssetID {
						found = &doc.Nodes[i]
						break
					}
				}
				if found == nil {
					n := canvas.Node{ID: id(),
						Type:          "image",
						SchemaVersion: 1,
						Name:          "参考图片",
						Position:      canvas.Point{},
						Size: canvas.Size{Width: 480,
							Height: 480},
						Data: canvas.Data{AssetID: input.AssetID}}
					newReferenceNodes = append(newReferenceNodes, n)
					found = &newReferenceNodes[len(newReferenceNodes)-1]
				}
				references = append(references, *found)
				seen[input.AssetID] = true
			}
		}
		if in.Kind != "audio" &&
			in.ReferenceNodeIDs == nil &&
			target == nil &&
			len(references) == 0 &&
			r.MediaOptions.ReferenceImageID != "" {
			for _, n := range doc.Nodes {
				if n.Type == "image" && n.Data.AssetID == r.MediaOptions.ReferenceImageID {
					references = append(references, n)
					break
				}
			}
			if len(references) == 0 {
				return nil, "canvas_node_not_found", nil
			}
		}
		if len(references) > 4 {
			return nil, "invalid_tool_arguments", nil
		}
	} else if in.NodeID != "" || (in.ReferenceNodeIDs != nil && in.Kind != "audio") {
		return nil, "canvas_context_required", nil
	}
	styleRefs := mediaStyleReferences(r.MediaOptions, standaloneReferences, references, style)
	if len(styleRefs) > 4 {
		return nil, "invalid_tool_arguments", nil
	}
	if source == nil || r.MediaOptions.Followup.Mode == "revise" {
		in.Prompt = styleMediaPrompt(in.Prompt, styleRefs, style)
	}
	prompt, promptParts := boundMediaPrompt(in.Prompt, references)
	selections := r.MediaOptions.selections(in.Kind)
	if len(selections) == 0 {
		return nil, "media_model_not_selected", nil
	}
	if in.ModelID != "" && !validID(in.ModelID) {
		return nil, "invalid_tool_arguments", nil
	}
	if target != nil && target.Data.Generation != nil {
		if in.ModelID != "" && in.ModelID != target.Data.Generation.ModelID {
			return nil, "canvas_node_changed", nil
		}
		in.ModelID = target.Data.Generation.ModelID
	}
	var count int64
	if e := tx.Model(&MediaRequest{}).Where("run_id = ?", r.ID).Count(&count).Error; e != nil {
		return nil, "", e
	}
	var snap snapshot
	if e := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); e != nil {
		return nil, "", e
	}
	policy := runPolicy(snap)
	if count >= int64(policy.Task.AgentMediaRequests) {
		return nil, "media_request_limit", nil
	}
	tx = tx.WithContext(sales.WithActor(tx.Statement.Context, r.UserID))
	store := s.Models.WithDB(tx)
	list := store.AgentMediaCatalog
	if r.MediaOptions.Context != nil || (in.Kind == "image" && len(standaloneReferences) > 0) {
		list = store.Public
	}
	catalog, e := list(tx.Statement.Context)
	if e != nil {
		return nil, "", e
	}
	images := 0
	if r.MediaOptions.Context != nil {
		images = len(styleRefs)
	} else if in.Kind == "image" {
		images = len(standaloneReferences)
	}
	selection, selectionError := selectRunMediaModel(r, &in, catalog, selections, images)
	if selectionError != "" {
		return nil, selectionError, nil
	}
	if target != nil && target.Data.Generation != nil && target.Data.Generation.TemplateRevision != selection.Revision {
		return nil, "media_model_changed", nil
	}
	var model *models.PublicModel
	for i := range catalog {
		if catalog[i].ID == selection.ID && catalog[i].Kind == in.Kind && catalog[i].CanGenerate {
			model = &catalog[i]
			break
		}
	}
	if model == nil || model.Revision != selection.Revision {
		return nil, "media_model_changed", nil
	}
	var nodeParams map[string]any
	if target != nil && target.Data.Generation != nil {
		nodeParams = target.Data.Generation.Parameters
	}
	_, configuredSize := nodeParams["size"]
	overrides, valid := imageSizingFor(*model).resolve(in.Parameters, snap.RequireImageSize && !configuredSize)
	if !valid {
		const code = "invalid_tool_arguments"
		issue := toolIssue{Path: "/parameters", Rule: "image_size",
			Message: "Missing or incompatible image dimensions."}
		return toolErrorDetails(code, []toolIssue{issue},
			"Nothing submitted. For each new image choose parameters.ratio from its model's imageRatios "+
				"or supply parameters.size in pixels. Correct all items and resubmit together."), code, nil
	}
	parameters, valid := mergeMediaParameters(in.Kind, model, *selection, nodeParams, overrides)
	if !valid {
		return nil, "invalid_tool_arguments", nil
	}
	// Validate now for the review card, then again on approval under the config lock.
	execution,
		e := s.Models.WithDB(tx).ResolveExecution(tx.Statement.Context,
		model.ID,
		model.Revision,
		parameters)
	if e == nil {
		e = execution.ValidateInput(prompt, images, 0)
	}
	if e != nil {
		if errors.Is(e, models.ErrInvalid) || errors.Is(e, models.ErrConflict) || errors.Is(e, models.ErrNotFound) {
			return nil, "invalid_media_configuration", nil
		}
		return nil, "", e
	}
	if r.MediaOptions.Canvas != nil && (in.Kind != "image" || count >= int64(len(r.MediaOptions.Canvas.NodeIDs))) {
		return nil, "media_request_limit", nil
	}
	req := MediaRequest{AudioMode: model.AudioMode, CrewRunID: lead, CrewAgentID: in.CrewLead,
		VoiceID:        in.VoiceID,
		ID:             id(),
		RunID:          r.ID,
		SessionID:      r.SessionID,
		UserID:         r.UserID,
		StepID:         step.ID,
		Kind:           in.Kind,
		ModelID:        model.ID,
		ModelRevision:  model.Revision,
		ModelName:      model.Name,
		Prompt:         prompt,
		Parameters:     parameters,
		PermissionMode: r.MediaOptions.PermissionMode,
		Status:         "pending",
		Revision:       1}
	if r.MediaOptions.Canvas != nil {
		canvasID := r.MediaOptions.Canvas.CanvasID
		nodeID := r.MediaOptions.Canvas.NodeIDs[count]
		req.CanvasID, req.CanvasNodeID = &canvasID, &nodeID
	}
	if r.MediaOptions.Context != nil {
		canvasID := doc.Canvas.ID
		req.CanvasID = &canvasID
		nodeID := id()
		if target != nil {
			nodeID = target.ID
		}
		req.CanvasNodeID = &nodeID
		batch := canvas.EmptyBatch(id(), doc.Canvas.Revision)
		batch.Nodes.Create = append(batch.Nodes.Create, newReferenceNodes...)
		prepareMediaNode(&batch, doc, target, nodeID, in, req, parameters, promptParts)
		req.InputAssetIDs = []string{}
		for i, n := range references {
			req.InputAssetIDs = append(req.InputAssetIDs, n.Data.AssetID)
			batch.Edges.Create = append(batch.Edges.Create,
				canvas.Edge{ID: id(),
					Source:     n.ID,
					Target:     nodeID,
					SourcePort: "image",
					TargetPort: "reference-image",
					Order:      i})
		}
		req.InputAssetIDs = appendStyleAssets(req.InputAssetIDs, style)
		if preparation != nil {
			if preparation.targets[nodeID] {
				return nil, "duplicate_media_target", nil
			}
			preparation.targets[nodeID] = true
			if preparation.document == nil {
				preparation.batch = canvas.EmptyBatch(id(), doc.Canvas.Revision)
			}
			preparation.batch.Nodes.Create = append(preparation.batch.Nodes.Create, batch.Nodes.Create...)
			preparation.batch.Nodes.Update = append(preparation.batch.Nodes.Update, batch.Nodes.Update...)
			preparation.batch.Edges.Create = append(preparation.batch.Edges.Create, batch.Edges.Create...)
			preparation.batch.Edges.Delete = append(preparation.batch.Edges.Delete, batch.Edges.Delete...)
			doc.Nodes = append(doc.Nodes, batch.Nodes.Create...)
			preparation.document = &doc
		} else {
			placeMediaNodes(doc, &batch, map[string]bool{nodeID: true}, r.MediaOptions.Context.SelectedNodeIDs)
			op, err := s.createCanvasOperation(tx, r, *step, "media_prepare", batch)
			if err != nil {
				return nil, "", err
			}
			req.CanvasOperationID = &op.ID
		}
	}
	if req.CanvasID == nil && in.Kind == "image" {
		req.InputAssetIDs = standaloneReferences
	}
	if req.InputAssetIDs == nil {
		req.InputAssetIDs = []string{}
	}
	return s.persistMediaProposal(tx, r, step, req)
}

func (s *Service) persistMediaProposal(tx *gorm.DB, r *Run, step *Step, req MediaRequest) (any, string, error) {
	if req.PermissionMode == "automatic" && r.ExecutionSource == "connector" && r.BillingProtocol != 0 {
		parent, err := credits.BudgetEnforcedTx(tx, "run:"+runBudgetID(*r))
		if err != nil {
			return nil, "", err
		}
		if parent {
			req.PermissionMode = "manual"
		}
	}
	if e := tx.Create(&req).Error; e != nil {
		return nil, "", e
	}
	if req.PermissionMode == "automatic" && req.CanvasID == nil {
		if e := s.enqueueMedia(tx, *r, &req); e != nil {
			return nil, "", e
		}
	}
	if e := appendEvent(tx, r, "media_requested", step); e != nil {
		return nil, "", e
	}
	return req, "", nil
}

// Web automatic runs inherit the send-time authorization. A manual proposal
// reaches enqueue only after the user approves its current revision.
func agentMediaAdmission(tx *gorm.DB, run Run, mode string) *gorm.DB {
	if run.ExecutionSource != "web" || (mode != "automatic" && mode != "manual") {
		return tx
	}
	return credits.AuthorizeAgentMediaTx(tx, "run:"+runBudgetID(run))
}

func (s *Service) enqueueMedia(tx *gorm.DB, run Run, req *MediaRequest) error {
	sqlTx, ok := tx.Statement.ConnPool.(*sql.Tx)
	if !ok || s.Media == nil {
		return ErrUnavailable
	}
	references := req.InputAssetIDs
	if len(references) == 0 && req.Kind == "image" && run.MediaOptions.ReferenceImageID != "" {
		references = []string{run.MediaOptions.ReferenceImageID}
	}
	tx = agentMediaAdmission(tx, run, req.PermissionMode)
	task,
		e := s.Media.CreateAgentTaskTx(tx.Statement.Context,
		tx,
		sqlTx,
		req.UserID,
		generation.Input{AudioMode: req.AudioMode,
			VoiceID:          req.VoiceID,
			LegacyBilling:    run.BillingProtocol == 0,
			ParentChargeID:   "run:" + runBudgetID(run),
			RequestID:        req.ID,
			NodeID:           req.ID,
			ModelID:          req.ModelID,
			TemplateRevision: req.ModelRevision,
			Prompt:           req.Prompt,
			Parameters:       req.Parameters,
			InputAssetIDs:    references},
		req.Kind)
	if e != nil {
		return e
	}
	req.GenerationTaskID = &task.ID
	req.Status = "approved"
	req.Revision++
	return tx.Model(req).Updates(map[string]any{"generation_task_id": task.ID,
		"status":   req.Status,
		"revision": req.Revision}).Error
}
func (s *Service) DecideMedia(ctx context.Context, user, requestID string, in MediaDecision) (MediaRequest, error) {
	var req MediaRequest
	if !validID(requestID) || in.Revision < 1 {
		return req, ErrInvalid
	}
	e := credits.Admission(ctx, s.DB, func(tx *gorm.DB, _ *sql.Tx) error {
		return s.decideMediaTx(tx, user, requestID, in, &req)
	})
	return req, e
}

const mediaRequestWithLead = `agent_media_requests.*, (SELECT c.agent_id FROM agent_runs c
    WHERE c.id=agent_media_requests.crew_run_id AND c.user_id=agent_media_requests.user_id
    AND (c.id=agent_media_requests.run_id OR c.parent_run_id=agent_media_requests.run_id)) AS crew_agent_id`

func (s *Service) MediaRequests(ctx context.Context, user, sessionID string) ([]MediaRequest, error) {
	rows := []MediaRequest{}
	if !validID(sessionID) {
		return rows, ErrNotFound
	}
	var session Session
	if e := s.DB.ORM.WithContext(ctx).Where("id = ? AND user_id = ?", sessionID, user).First(&session).Error; e != nil {
		return rows, lookup(e)
	}
	if e := s.DB.ORM.WithContext(ctx).Select(mediaRequestWithLead).Where("session_id = ? AND user_id = ?",
		sessionID,
		user).Order("created_at,id").Find(&rows).Error; e != nil {
		return rows, e
	}
	for i := range rows {
		if rows[i].GenerationTaskID != nil {
			if s.Media == nil {
				return nil, ErrUnavailable
			}
			task, e := s.Media.Get(ctx, user, *rows[i].GenerationTaskID)
			if e != nil {
				return nil, e
			}
			rows[i].Generation = &task
			if e := canvasResultState(s.DB.ORM.WithContext(ctx), &rows[i]); e != nil {
				return nil, e
			}
		}
	}
	if err := s.addCanvasStyleReferences(s.DB.ORM.WithContext(ctx), user, rows); err != nil {
		return nil, err
	}
	return rows, nil
}
func cancelPendingMedia(tx *gorm.DB, r *Run) error {
	var rows []MediaRequest
	if e := tx.Where("run_id = ? AND status = 'pending'", r.ID).Find(&rows).Error; e != nil {
		return e
	}
	for _, req := range rows {
		if e := tx.Model(&req).Updates(map[string]any{"status": "cancelled",
			"revision": req.Revision + 1}).Error; e != nil {
			return e
		}
		var step Step
		if e := tx.First(&step, req.StepID).Error; e != nil {
			return e
		}
		if e := appendEvent(tx, r, "media_cancelled", &step); e != nil {
			return e
		}
	}
	return nil
}

// CanvasSubmission identifies the current edit lease; inputs come from the frozen proposal
// and are checked against the saved graph by the generation service.
type CanvasSubmission struct {
	Revision        int64  `json:"revision"`
	CanvasRevision  int64  `json:"canvasRevision"`
	SessionID       string `json:"sessionId"`
	LeaseGeneration int64  `json:"leaseGeneration"`
}

func (s *Service) SubmitCanvasMedia(ctx context.Context, user, requestID string, in CanvasSubmission) (MediaRequest, error) {
	var req MediaRequest
	if !validID(requestID) ||
		in.Revision < 1 ||
		in.CanvasRevision < 0 ||
		!validID(in.SessionID) ||
		in.LeaseGeneration < 1 {
		return req, ErrInvalid
	}
	err := credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		return s.submitCanvasMediaTx(tx, sqlTx, user, requestID, in, &req)
	})
	if err != nil {
		return req, err
	}
	if req.GenerationTaskID != nil {
		task, e := s.Media.Get(ctx, user, *req.GenerationTaskID)
		if e != nil {
			return req, e
		}
		req.Generation = &task
	}
	return req, nil
}

func (s *Service) CanvasMediaRequests(ctx context.Context, user, canvasID string) ([]MediaRequest, error) {
	rows := []MediaRequest{}
	if !validID(canvasID) {
		return rows, ErrNotFound
	}
	var count int64
	if e := s.DB.ORM.WithContext(ctx).Table("canvases").Where("id = ? AND owner_id = ? AND scope_id=?",
		canvasID,
		user,
		scope.PersonalID(user)).Count(&count).Error; e != nil {
		return nil, e
	}
	if count != 1 {
		return nil, ErrNotFound
	}
	if e := s.DB.ORM.WithContext(ctx).
		Select(mediaRequestWithLead).
		Where("canvas_id = ? AND user_id = ?",
			canvasID,
			user).Where("run_id NOT IN (SELECT id FROM agent_runs WHERE execution_source = 'connector')").
		Order("created_at,id").Find(&rows).Error; e != nil {
		return nil, e
	}
	for i := range rows {
		if rows[i].GenerationTaskID != nil {
			task, e := s.Media.Get(ctx, user, *rows[i].GenerationTaskID)
			if e != nil {
				return nil, e
			}
			rows[i].Generation = &task
		}
	}
	if err := s.addCanvasStyleReferences(s.DB.ORM.WithContext(ctx), user, rows); err != nil {
		return nil, err
	}
	return rows, nil
}

func (s *Service) decideMediaTx(tx *gorm.DB, user, requestID string, in MediaDecision, req *MediaRequest) error {
	if e := userActive(tx, user); e != nil {
		return e
	}
	if e := tx.Where("id = ? AND user_id = ?", requestID, user).First(req).Error; e != nil {
		return lookup(e)
	}
	// Run then request is the same lock order as tool execution and stopping.
	var run Run
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&run,
		"id = ? AND user_id = ?",
		req.RunID,
		user).Error; e != nil {
		return lookup(e)
	}
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(req, "id = ?", requestID).Error; e != nil {
		return e
	}
	target := "rejected"
	if in.Approve {
		target = "approved"
	}
	if req.Status == target && (in.Revision == req.Revision || in.Revision == req.Revision-1) {
		return nil
	}
	if req.Revision != in.Revision || req.Status != "pending" {
		return ErrConflict
	}
	if in.Approve {
		if req.CanvasID != nil {
			return ErrInvalid
		}
		if run.StopRequested || (!active(run) && run.Status != "succeeded") {
			return ErrConflict
		}
		if e := s.enqueueMedia(tx, run, req); e != nil {
			return e
		}
	} else {
		req.Status = "rejected"
		req.Revision++
		if e := tx.Model(req).Updates(map[string]any{"status": req.Status, "revision": req.Revision}).Error; e != nil {
			return e
		}
	}
	var step Step
	if e := tx.First(&step, req.StepID).Error; e != nil {
		return e
	}
	return appendEvent(tx, &run, "media_"+target, &step)
}

func (s *Service) submitCanvasMediaTx(tx *gorm.DB, sqlTx *sql.Tx, user, requestID string, in CanvasSubmission, req *MediaRequest) error {
	if e := userActive(tx, user); e != nil {
		return e
	}
	if e := tx.Where("id = ? AND user_id = ?", requestID, user).First(req).Error; e != nil {
		return lookup(e)
	}
	var run Run
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&run,
		"id = ? AND user_id = ?",
		req.RunID,
		user).Error; e != nil {
		return lookup(e)
	}
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(req, "id = ?", requestID).Error; e != nil {
		return e
	}
	if req.CanvasID == nil || req.CanvasNodeID == nil || *req.CanvasID != runCanvasID(run) {
		return ErrInvalid
	}
	if req.Status == "approved" && (in.Revision == req.Revision || in.Revision == req.Revision-1) {
		return nil
	}
	if req.Status != "pending" ||
		req.Revision != in.Revision ||
		run.StopRequested ||
		(!active(run) &&
			run.Status != "succeeded") {
		return ErrConflict
	}
	references := req.InputAssetIDs
	if run.MediaOptions.Context != nil {
		if req.CanvasOperationID == nil {
			return ErrInvalid
		}
		var op CanvasOperation
		if e := tx.First(&op, "id = ? AND run_id = ?", *req.CanvasOperationID, run.ID).Error; e != nil {
			return e
		}
		if op.Status != "applied" {
			return ErrConflict
		}
	} else {
		references = []string{run.MediaOptions.ReferenceImageID}
	}
	style, err := s.runSkillStyle(run)
	if err != nil {
		return err
	}
	if req.Kind != "image" {
		style = nil
	}

	tx = agentMediaAdmission(tx, run, req.PermissionMode)
	task,
		e := s.Media.CreateAgentCanvasTaskTx(tx.Statement.Context,
		tx,
		sqlTx,
		user,
		generation.Input{AudioMode: req.AudioMode,
			VoiceID:        req.VoiceID,
			LegacyBilling:  run.BillingProtocol == 0,
			ParentChargeID: "run:" + runBudgetID(run),

			CanvasID:        *req.CanvasID,
			CanvasRevision:  in.CanvasRevision,
			SessionID:       in.SessionID,
			LeaseGeneration: in.LeaseGeneration,

			RequestID: req.ID, NodeID: *req.CanvasNodeID, ModelID: req.ModelID, TemplateRevision: req.ModelRevision,
			Prompt: req.Prompt, Parameters: req.Parameters, InputAssetIDs: references,
		}, req.Kind, styleAssetIDs(style))
	if e != nil {
		return e
	}
	req.GenerationTaskID, req.Status, req.Revision = &task.ID, "approved", req.Revision+1
	if e := tx.Model(req).Updates(map[string]any{"generation_task_id": task.ID,
		"status":   req.Status,
		"revision": req.Revision}).Error; e != nil {
		return e
	}
	var step Step
	if e := tx.First(&step, req.StepID).Error; e != nil {
		return e
	}
	return appendEvent(tx, &run, "media_approved", &step)
}

func (s *Service) resolveMediaProposal(tx *gorm.DB, r Run, stepID int64, args json.RawMessage,
	preparation *mediaPreparation) (mediaToolInput, *MediaRequest, string, error) {
	var in mediaToolInput
	if decodeArgs(args, &in) != nil || !in.valid() {
		return in, nil, "invalid_tool_arguments", nil
	}
	if in.Kind == "audio" {
		if in.ReferenceNodeIDs != nil && len(*in.ReferenceNodeIDs) > 0 {
			return in, nil, "invalid_tool_arguments", nil
		}
		empty := []string{}
		in.ReferenceNodeIDs = &empty
	}
	if code, err := s.checkImageProposal(tx, r, stepID, in.Kind, preparation); code != "" || err != nil {
		return in, nil, code, err
	}
	source, err := s.frozenMediaFollowup(r)
	return in, source, "", err
}
func prepareMediaNode(batch *canvas.Batch, doc canvas.Document, target *canvas.Node, nodeID string,
	in mediaToolInput, req MediaRequest, parameters map[string]any, parts []canvas.PromptPart) {
	g := &canvas.Generation{ModelID: req.ModelID,
		TemplateRevision: req.ModelRevision,
		Parameters:       parameters,
		Drafts:           map[string]map[string]any{}}
	if target == nil {
		n := canvas.Node{
			ID: nodeID, Type: in.Kind, SchemaVersion: 1,
			Name:     mediaOutputName(in.Name, in.Kind, in.Prompt),
			Position: canvas.Point{}, Size: canvas.Size{Width: 480, Height: 480},
			Data: canvas.Data{Prompt: req.Prompt, PromptParts: parts, Generation: g},
		}
		if in.Kind == "audio" {
			n.Data.Audio = &canvas.AudioConfig{Mode: req.AudioMode,
				VoiceID: req.VoiceID,
				Drafts:  map[string]canvas.AudioDraft{}}
		}
		batch.Nodes.Create = append(batch.Nodes.Create, n)
	} else {
		data := target.Data
		data.Prompt = req.Prompt
		data.PromptParts = parts
		data.Generation = g
		if in.Kind == "audio" {
			data.Audio = &canvas.AudioConfig{Mode: req.AudioMode,
				VoiceID: req.VoiceID,
				Drafts:  map[string]canvas.AudioDraft{}}
		}
		batch.Nodes.Update = append(batch.Nodes.Update,
			canvas.NodeUpdate{ID: nodeID,
				Changes: canvas.NodeChanges{Data: &data}})
		for _, edge := range doc.Edges {
			if edge.Target == nodeID {
				batch.Edges.Delete = append(batch.Edges.Delete, edge.ID)
			}
		}
	}

}

func (s *Service) applyMediaFollowup(tx *gorm.DB, r *Run, source *MediaRequest,
	in *mediaToolInput, preparation *mediaPreparation) (string, error) {
	if source != nil {
		// Recheck terminal state and ownership; frozen inputs remain authoritative.
		if _, err := s.mediaFollowupSource(tx, r.UserID, r.SessionID, r.MediaOptions); err != nil {
			if errors.Is(err, ErrConflict) || errors.Is(err, ErrInvalid) || errors.Is(err, ErrNotFound) {
				return "media_followup_changed", nil
			}
			return "", err
		}
		var count int64
		if err := tx.Model(&MediaRequest{}).Where("run_id = ?", r.ID).Count(&count).Error; err != nil {
			return "", err
		}
		if count > 0 || preparation != nil {
			return "media_followup_limit", nil
		}
		in.Kind, in.ModelID, in.NodeID = source.Kind, source.ModelID, ""
		in.Parameters, in.VoiceID = source.Parameters, source.VoiceID
		if r.MediaOptions.Followup.Mode != "revise" {
			in.Prompt = source.Prompt
		}
	}
	return "", nil
}

func mergeMediaParameters(kind string, model *models.PublicModel, selection MediaSelection,
	nodeParams, overrides map[string]any) (map[string]any, bool) {
	parameters := map[string]any{}
	for _, field := range model.Fields {
		parameters[field.Key] = field.Default
	}
	for key, value := range nodeParams {
		parameters[key] = value
	}
	for key, value := range overrides {
		if _, ok := parameters[key]; !ok {
			return nil, false
		}
		// An existing image node owns its background even if the tool supplies a default.
		if kind == "image" && key == "background" {
			if _, configured := nodeParams[key]; configured {
				continue
			}
		}
		parameters[key] = value
	}
	applyImageParameters(kind, selection, parameters)
	return parameters, true
}

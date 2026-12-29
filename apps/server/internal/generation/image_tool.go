package generation

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"opengencanvas.local/server/internal/credits"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
)

const ImageToolSource = "image-generator"

func validGenerationNode(in Input) bool {
	if in.toolImage || in.toolVideo {
		return in.NodeID == "" && in.CanvasID == ""
	}
	return validID(in.NodeID)
}

func generationSource(in Input) string {
	if in.avatar != nil {
		return DigitalHumanSource
	}
	if in.toolVideo {
		return VideoToolSource
	}
	if in.toolImage {
		return ImageToolSource
	}
	return ""
}

func generationHashBytes(in Input, raw []byte) []byte {
	if in.toolVideo {
		if in.retake != nil {
			selection, _ := json.Marshal(in.retake)
			return append(append([]byte("video-retake\x00"), selection...), raw...)
		}
		if in.avatar != nil {
			speech, _ := json.Marshal(in.avatar)
			return append(append([]byte("digital-human\x00"), speech...), raw...)
		}
		return append([]byte("video-generator\x00"), raw...)
	}
	if in.toolImage {
		prefix := append([]byte("image-generator\x00"), []byte(in.toolStyleJSON)...)
		return append(append(prefix, []byte(in.toolProductJSON)...), raw...)
	}
	return raw
}

// ImageToolInput deliberately has no canvas, node, lease or upstream fields.
type ImageToolInput struct {
	Creation           *ImageCreationSelection `json:"creation,omitempty"`
	ProductToolVersion *int64                  `json:"productToolVersion,omitempty"`
	ProductSet         *ProductSetSelection    `json:"productSet,omitempty"`
	Style              *ImageStyleSelection    `json:"style,omitempty"`
	Count              int                     `json:"count"`
	ScopeID            string                  `json:"scopeId"`
	RequestID          string                  `json:"requestId"`
	ModelID            string                  `json:"modelId"`
	TemplateRevision   string                  `json:"templateRevision"`
	Prompt             string                  `json:"prompt"`
	Parameters         map[string]any          `json:"parameters"`
	InputAssetIDs      []string                `json:"inputAssetIds"`
}

type ImageToolBatch struct {
	CreationRevision int64  `json:"creationRevision,omitempty"`
	CreationID       string `json:"creationId,omitempty"`
	VersionID        string `json:"versionId,omitempty"`
	RequestID        string `json:"requestId"`
	Tasks            []Task `json:"tasks"`
}

type imageToolReceipt struct {
	UserID      string `gorm:"primaryKey"`
	RequestID   string `gorm:"primaryKey"`
	ScopeID     string
	RequestHash string
	TaskIDs     string `gorm:"type:jsonb"`
	CreatedAt   time.Time
}

func (imageToolReceipt) TableName() string { return "image_tool_requests" }

func (s *Service) CreateToolImages(ctx context.Context, user string, input ImageToolInput) (ImageToolBatch, error) {
	return s.createToolImages(ctx, user, input, false)
}

func (s *Service) createToolImages(
	ctx context.Context, user string, input ImageToolInput, preview bool,
) (ImageToolBatch, error) {
	if input.ScopeID == "" || s.Queue == nil || !validID(input.RequestID) ||
		input.Count < 1 || input.Count > toolBatchLimit(input) {
		return ImageToolBatch{}, ErrInvalid
	}
	if preview && input.Creation != nil {
		return ImageToolBatch{}, ErrInvalid
	}
	if input.Creation == nil {
		if _, err := productSetInputs(input, ""); err != nil {
			return ImageToolBatch{}, err
		}
	}
	raw, err := json.Marshal(input)
	if err != nil {
		return ImageToolBatch{}, ErrInvalid
	}
	if preview {
		raw = append([]byte("image-style-preview\x00"), raw...)
	}
	sum := sha256.Sum256(raw)
	digest := hex.EncodeToString(sum[:])
	batch := ImageToolBatch{RequestID: input.RequestID, Tasks: []Task{}}
	err = credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		return s.acceptToolImageBatchTx(ctx, tx, sqlTx, user, input, digest, preview, &batch)
	})
	if err != nil {
		return ImageToolBatch{}, err
	}
	return batch, nil
}

func (s *Service) acceptToolImageBatchTx(
	ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, user string, input ImageToolInput,
	digest string, preview bool, batch *ImageToolBatch,
) error {
	if err := platform.LockUser(tx, user); err != nil {
		return err
	}
	if err := authorizeStylePreview(tx, user, input, preview); err != nil {
		return err
	}
	if err := scope.EnsurePersonal(tx, user); err != nil {
		return err
	}
	if _, err := scope.Resolve(tx, user, input.ScopeID, scope.Read); err != nil {
		return err
	}
	var receipt imageToolReceipt
	err := tx.First(&receipt, "user_id=? AND request_id=?", user, input.RequestID).Error
	if err == nil {
		batch.Tasks, err = s.restoreToolBatch(tx, user, receipt, input.ScopeID, digest)
		if err == nil {
			err = attachCreationBatch(tx, user, batch)
		}
		return err
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	if err := s.validateProductToolBinding(ctx, tx, user, input); err != nil {
		return err
	}
	creation, err := s.prepareImageCreation(tx, user, input)
	if err != nil {
		return err
	}
	batch.Tasks, err = s.createToolBatchTx(ctx, tx, sqlTx, user, input, digest)
	if err == nil {
		err = s.appendImageVersion(tx, user, input, creation, batch.Tasks)
	}
	if err == nil {
		err = attachCreationBatch(tx, user, batch)
	}
	if err == nil && preview {
		err = recordStylePreview(tx, batch.Tasks[0])
	}
	return err
}

func toolRequestID(request string, index int) string { return credits.MediaRequestID(request, index) }

func (s *Service) readToolBatch(tx *gorm.DB, user string, receipt imageToolReceipt) ([]Task, error) {
	var ids []string
	if json.Unmarshal([]byte(receipt.TaskIDs), &ids) != nil || len(ids) < 1 || len(ids) > 12 {
		return nil, ErrInvalid
	}
	rows := []Task{}
	if err := tx.Where("id IN ? AND user_id=? AND scope_id=? AND source=?", ids, user,
		receipt.ScopeID, ImageToolSource).Order("created_at,id").Find(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) != len(ids) {
		return nil, ErrNotFound
	}
	return s.views(tx, user, rows)
}

// ToolImageRequest reconciles an unknown POST response without dispatching work.
func (s *Service) ToolImageRequest(ctx context.Context, user, scopeID, requestID string) (ImageToolBatch, error) {
	batch := ImageToolBatch{RequestID: requestID, Tasks: []Task{}}
	if !validID(requestID) || scopeID == "" {
		return batch, ErrInvalid
	}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
			return err
		}
		var receipt imageToolReceipt
		err := tx.First(&receipt, "user_id=? AND request_id=? AND scope_id=?", user, requestID, scopeID).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		batch.Tasks, err = s.readToolBatch(tx, user, receipt)
		if err == nil {
			err = attachCreationBatch(tx, user, &batch)
		}
		return err
	})
	return batch, err
}

type ImageToolPage struct {
	Tasks      []Task  `json:"tasks"`
	NextCursor *string `json:"nextCursor"`
}

type ImageToolQuery struct {
	StudioProjectID                 string
	ScopeID, Cursor, Status, Search string
	ProductSet                      bool
	Legacy                          bool
	ProductTool                     string
	DedicatedTool                   string
}

func (s *Service) ToolImages(ctx context.Context, user string, in ImageToolQuery) (ImageToolPage, error) {
	page := ImageToolPage{Tasks: []Task{}}
	if in.ScopeID == "" || len(in.Search) > 300 || len(in.Cursor) > 300 ||
		(in.ProductTool != "" && !validProductTool(in.ProductTool)) {
		return page, ErrInvalid
	}
	before, beforeID, err := parseToolCursor(in.Cursor)
	if err != nil {
		return page, err
	}
	if in.Status != "" && in.Status != "active" && in.Status != "succeeded" &&
		in.Status != "failed" && in.Status != "uncertain" {
		return page, ErrInvalid
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if in.ScopeID == scope.PersonalID(user) {
			if err := scope.EnsurePersonal(tx, user); err != nil {
				return err
			}
		}
		if _, err := scope.Resolve(tx, user, in.ScopeID, scope.Read); err != nil {
			return err
		}
		q := tx.Where("scope_id=? AND source=? AND kind='image'", in.ScopeID, ImageToolSource).
			Where("NOT EXISTS (SELECT 1 FROM image_style_preview_tasks p WHERE p.task_id=image_tasks.id)")
		q = toolImageHistoryQuery(q, in)
		if beforeID != "" {
			q = q.Where("created_at<? OR (created_at=? AND id<?)", before, before, beforeID)
		}
		if in.Search != "" {
			q = q.Where("strpos(lower(prompt), lower(?)) > 0 OR strpos(lower(model_name), lower(?)) > 0",
				in.Search, in.Search)
		}
		if in.Status == "active" {
			q = q.Where("status IN ?", active)
		} else if in.Status != "" {
			q = q.Where("status=?", in.Status)
		}
		rows := []Task{}
		if err := q.Order("created_at DESC,id DESC").Limit(25).Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) > 24 {
			last := rows[23]
			value := last.CreatedAt.UTC().Format(time.RFC3339Nano) + "|" + last.ID
			cursor := base64.RawURLEncoding.EncodeToString([]byte(value))
			page.NextCursor = &cursor
			rows = rows[:24]
		}
		var err error
		page.Tasks, err = s.views(tx, user, rows)
		return err
	})
	return page, err
}

func (s *Service) createToolBatchTx(
	ctx context.Context, tx *gorm.DB, sqlTx *sql.Tx, user string, input ImageToolInput, digest string,
) ([]Task, error) {
	prefix, snapshot, err := imageTemplatePrompt(tx, input)
	if err != nil {
		return nil, err
	}
	inputs, err := productSetInputs(input, prefix)
	if err != nil {
		return nil, err
	}
	tasks := []Task{}
	ids := []string{}
	for index := 0; index < input.Count; index++ {
		if !creationSlotSelected(input, index+1) {
			continue
		}
		in, err := applyImageTarget(inputs[index], input.Creation, index, snapshot)
		if err != nil {
			return nil, err
		}
		in.RequestID = toolRequestID(input.RequestID, index)
		task, err := s.createTx(ctx, tx, sqlTx, user, in, "image")
		if err != nil {
			return nil, err
		}
		ids = append(ids, task.ID)
		tasks = append(tasks, task)
	}
	encoded, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	if err := tx.Create(&imageToolReceipt{UserID: user, RequestID: input.RequestID, ScopeID: input.ScopeID,
		RequestHash: digest, TaskIDs: string(encoded)}).Error; err != nil {
		return nil, err
	}
	return s.views(tx, user, tasks)
}

func parseToolCursor(cursor string) (time.Time, string, error) {
	var before time.Time
	var beforeID string
	if cursor != "" {
		raw, err := base64.RawURLEncoding.DecodeString(cursor)
		parts := strings.SplitN(string(raw), "|", 2)
		if err != nil || len(parts) != 2 || !validID(parts[1]) {
			return time.Time{}, "", ErrInvalid
		}
		before, err = time.Parse(time.RFC3339Nano, parts[0])
		if err != nil {
			return time.Time{}, "", ErrInvalid
		}
		beforeID = parts[1]
	}
	return before, beforeID, nil
}

func productHistoryQuery(q *gorm.DB, productSet bool, tool string) *gorm.DB {
	if tool != "" {
		return q.Where("product_set IS NOT NULL AND COALESCE(product_set->>'tool', 'product-set')=?", tool)
	}
	if productSet {
		return q.Where("product_set IS NOT NULL")
	}
	return q.Where("product_set IS NULL")
}

func (s *Service) validateProductToolBinding(
	ctx context.Context, tx *gorm.DB, user string, input ImageToolInput,
) error {
	if input.ProductSet == nil {
		if input.ProductToolVersion != nil {
			return ErrInvalid
		}
		return nil
	}
	if _, err := scope.Resolve(tx, user, input.ScopeID, scope.Write); err != nil {
		return err
	}
	tool := input.ProductSet.Tool
	if tool == "" {
		tool = "product-set"
	}
	return s.Models.WithDB(tx).ValidateEcommerceSelection(ctx, tool, input.ProductToolVersion,
		input.ModelID, input.TemplateRevision, input.Parameters)
}

func (s *Service) restoreToolBatch(
	tx *gorm.DB, user string, receipt imageToolReceipt, scopeID, digest string,
) ([]Task, error) {
	if receipt.ScopeID != scopeID || receipt.RequestHash != digest {
		return nil, ErrConflict
	}
	return s.readToolBatch(tx, user, receipt)
}

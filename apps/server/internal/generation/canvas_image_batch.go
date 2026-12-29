package generation

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"opengencanvas.local/server/internal/credits"
	"reflect"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
)

type CanvasImageBatchInput struct {
	RequestID string  `json:"requestId"`
	Items     []Input `json:"items"`
}
type canvasImageReceipt struct {
	UserID    string `gorm:"primaryKey"`
	RequestID string `gorm:"primaryKey"`
	InputHash string
}

func (canvasImageReceipt) TableName() string { return "canvas_image_batches" }
func batchDigest(in CanvasImageBatchInput) (string, error) {
	if !validID(in.RequestID) || len(in.Items) < 2 || len(in.Items) > 8 {
		return "", ErrInvalid
	}
	base := in.Items[0]
	if base.ImageOperation != nil && base.ImageOperation.Kind != "expand" {
		return "", ErrInvalid
	}
	seen := map[string]bool{}
	inputs := make([]Input, len(in.Items))
	for i, v := range in.Items {
		if !validID(v.NodeID) || !validID(v.CanvasID) || seen[v.NodeID] ||
			v.CanvasID != base.CanvasID || v.ScopeID != base.ScopeID ||
			v.ModelID != base.ModelID || v.TemplateRevision != base.TemplateRevision ||
			!reflect.DeepEqual(v.ImageOperation, base.ImageOperation) ||
			v.ImageRecipe != nil && v.ImageRecipe.Output != nil && v.ImageRecipe.Output.Format == "svg" {
			return "", ErrInvalid
		}
		seen[v.NodeID] = true
		v.RequestID = toolRequestID(in.RequestID, i)
		v.SessionID = ""
		v.LeaseGeneration = 0
		v.CanvasRevision = 0
		v.Collaboration = nil
		inputs[i] = v
	}
	raw, e := json.Marshal(inputs)
	if e != nil {
		return "", ErrInvalid
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:]), nil
}
func (s *Service) CreateCanvasImageBatch(ctx context.Context, user string, in CanvasImageBatchInput) ([]Task, error) {
	if s.Canvases == nil {
		return nil, ErrInvalid
	}
	digest, err := batchDigest(in)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(in.Items))
	scopeID := in.Items[0].ScopeID
	if scopeID == "" {
		scopeID = scope.PersonalID(user)
	}
	err = credits.Admission(ctx, s.DB, func(tx *gorm.DB, sqlTx *sql.Tx) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		if _, e := scope.Resolve(tx, user, scopeID, scope.Write); e != nil {
			return e
		}
		var receipt canvasImageReceipt
		e := tx.First(&receipt, "user_id=? AND request_id=?", user, in.RequestID).Error
		exists := e == nil
		if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		if exists && receipt.InputHash != digest {
			return ErrConflict
		}
		for i, item := range in.Items {
			item.RequestID = toolRequestID(in.RequestID, i)
			item.canvasBatchSize = len(in.Items)
			var task Task
			if exists {
				e = tx.Where("user_id=? AND request_id=? AND scope_id=?", user, item.RequestID, scopeID).
					First(&task).
					Error
			} else {
				task, e = s.createTx(ctx, tx, sqlTx, user, item, "image")
			}
			if e != nil {
				return e
			}
			ids = append(ids, task.ID)
		}
		if exists {
			return nil
		}
		return tx.Create(&canvasImageReceipt{UserID: user, RequestID: in.RequestID, InputHash: digest}).Error
	})
	if err != nil {
		return nil, err
	}
	return s.List(ctx, user, ids, scopeID)
}

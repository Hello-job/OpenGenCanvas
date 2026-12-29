package generation

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

type Output struct {
	ID     string `json:"id"`
	Index  int    `json:"index"`
	Role   string `json:"role"`
	Name   string `json:"name"`
	ZIndex int    `json:"zIndex"`
	Bounds []int  `json:"bounds,omitempty"`
	Asset  Asset  `json:"asset"`
}
type outputRow struct {
	TaskID      string `gorm:"primaryKey"`
	OutputIndex int    `gorm:"primaryKey"`
	AssetID     string
	Role        string
	Name        string
	ZIndex      int
	Bounds      *string `gorm:"type:jsonb"`
}

func (outputRow) TableName() string { return "image_task_outputs" }

type outputCheckpoint struct {
	Version int
	Outputs []apimart.ImageOutput
}

func outputID(task string, index int) string {
	if index == 0 {
		return task
	}
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s:image-output:%d", task, index)))
	b := sum[:16]
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	s := hex.EncodeToString(b)
	return s[:8] + "-" + s[8:12] + "-" + s[12:16] + "-" + s[16:20] + "-" + s[20:]
}
func (s *Service) taskOutputs(tx *gorm.DB, taskIDs []string, assets []Asset) (map[string][]Output, error) {
	result := map[string][]Output{}
	if len(taskIDs) == 0 {
		return result, nil
	}
	rows := []outputRow{}
	if err := tx.Where("task_id IN ?", taskIDs).Order("task_id,output_index").Find(&rows).Error; err != nil {
		return nil, err
	}
	byID := map[string]Asset{}
	for _, asset := range assets {
		asset.URL = "/api/v1/image-assets/" + asset.ID
		byID[asset.ID] = asset
	}
	// Archival can commit between the caller's asset read and this output read.
	// Recover only assets linked to the already authorized task IDs.
	missing := []string{}
	for _, row := range rows {
		if _, ok := byID[row.AssetID]; !ok {
			missing = append(missing, row.AssetID)
		}
	}
	if len(missing) > 0 {
		archived := []Asset{}
		if err := tx.Where("id IN ? AND task_id IN ?", missing, taskIDs).Find(&archived).Error; err != nil {
			return nil, err
		}
		for _, asset := range archived {
			asset.URL = "/api/v1/image-assets/" + asset.ID
			byID[asset.ID] = asset
		}
	}
	for _, row := range rows {
		asset, ok := byID[row.AssetID]
		if !ok || asset.TaskID != row.TaskID {
			return nil, ErrInvalid
		}
		item := Output{ID: row.AssetID, Index: row.OutputIndex, Role: row.Role, Name: row.Name, ZIndex: row.ZIndex, Asset: asset}
		if row.Bounds != nil && json.Unmarshal([]byte(*row.Bounds), &item.Bounds) != nil {
			return nil, ErrInvalid
		}
		result[row.TaskID] = append(result[row.TaskID], item)
	}
	return result, nil
}

func (s *Service) checkpointOutputs(ctx context.Context, task Task, result apimart.Task, saved runtimeSnapshot, p platform.Policy) error {
	outputs := result.Outputs
	if len(outputs) == 0 {
		outputs = []apimart.ImageOutput{{URL: result.ImageURL, Index: 0, Role: "image"}}
	}
	if len(outputs) > 17 {
		return storage.ErrInvalid
	}
	if saved.ImageOperation != nil {
		if saved.ImageOperation.Input.Kind == "cutout" || saved.ImageOperation.Input.Kind == "layers" {
			if len(outputs) < 2 || outputs[0].Role != "base" {
				return storage.ErrInvalid
			}
			for _, o := range outputs[1:] {
				if o.Role != "foreground" {
					return storage.ErrInvalid
				}
			}
		} else if len(outputs) != 1 {
			return storage.ErrInvalid
		}
	}
	sealed, err := s.Models.SealExecution(task.ID+":result", outputCheckpoint{Version: 1, Outputs: outputs})
	if err != nil {
		return err
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return saveOutputCheckpoint(tx, task, result.Bill, result.Usage, p, sealed, len(outputs))
	})
}

func saveOutputCheckpoint(tx *gorm.DB, task Task, bill *metering.Receipt, usage json.RawMessage,
	p platform.Policy, sealed []byte, count int,
) error {
	if err := platform.LockUser(tx, task.UserID); err != nil {
		return err
	}
	if err := scope.LockResources(tx, task.ScopeID); err != nil {
		return err
	}
	var current Task
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, "id=?", task.ID).Error; err != nil {
		return err
	}
	expected := "processing"
	if task.Synchronous {
		expected = "submitting"
	}
	if current.Status != expected {
		return nil
	}
	if err := platform.Release(tx, task.ID); err != nil {
		return err
	}
	if err := platform.ReserveOutputs(tx, task.UserID, task.ID, p.Resource, false, count, task.ScopeID); err != nil {
		return err
	}
	values := map[string]any{"status": "saving", "progress": 95, "encrypted_result": sealed}
	if task.Synchronous {
		values["upstream_task_id"] = task.UpstreamTaskID
		if task.BillingProtocol > 0 {
			if err := credits.RecordSupplierBillTx(tx, "media:"+task.ID, bill); err != nil {
				return err
			}
			if err := credits.AdvanceExecutionTx(tx, "media:"+task.ID, "succeeded", "", usage); err != nil {
				return err
			}
		}
	}
	return tx.Model(&Task{}).Where("id=? AND status=?", task.ID, expected).Updates(values).Error
}

func (s *Service) archiveImageOutputs(ctx context.Context, task Task, saved runtimeSnapshot, p platform.Policy) error {
	var checkpoint outputCheckpoint
	if err := s.Models.OpenExecution(task.ID+":result", task.EncryptedResult, &checkpoint); err != nil {
		// Pending tasks accepted by older releases sealed a single URL string.
		var url string
		if err := s.Models.OpenExecution(task.ID+":result", task.EncryptedResult, &url); err != nil {
			return storage.ErrInvalid
		}
		checkpoint = outputCheckpoint{Version: 1, Outputs: []apimart.ImageOutput{{URL: url, Role: "image", Index: 0}}}
	}
	if checkpoint.Version != 1 || len(checkpoint.Outputs) == 0 || len(checkpoint.Outputs) > 17 {
		return storage.ErrInvalid
	}
	var canvasSize string
	for i, item := range checkpoint.Outputs {
		if err := ctx.Err(); err != nil {
			return err
		}
		if item.Index != i {
			return storage.ErrInvalid
		}
		var count int64
		if err := s.DB.ORM.WithContext(ctx).Model(&outputRow{}).Where("task_id=? AND output_index=?", task.ID, i).Count(&count).Error; err != nil {
			return err
		}
		if count == 1 {
			continue
		}
		if saved.orderedLayers() && i > 0 {
			// The base can have been archived by a previous worker before a retry.
			if canvasSize == "" {
				var base Asset
				if err := s.DB.ORM.WithContext(ctx).Select("width", "height").
					First(&base, "id=? AND task_id=?", outputID(task.ID, 0), task.ID).Error; err != nil {
					return err
				}
				canvasSize = fmt.Sprintf("%dx%d", base.Width, base.Height)
			}
			if item.Size != "" && item.Size != canvasSize {
				return storage.ErrInvalid
			}
			item.Size = canvasSize
		}
		data, err := s.imageOutputBytes(ctx, task, item.URL)
		if err != nil {
			return err
		}
		id := outputID(task.ID, i)
		object, err := s.prepareImageOutput(ctx, task, saved, item, data, id, p)
		if err != nil {
			return err
		}
		err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			if err := platform.LockUser(tx, task.UserID); err != nil {
				return err
			}
			if err := scope.LockResources(tx, task.ScopeID); err != nil {
				return err
			}
			var current Task
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, "id=?", task.ID).Error; err != nil {
				return err
			}
			if current.Status != "saving" {
				return nil
			}
			var existing int64
			if err := tx.Model(&outputRow{}).Where("task_id=? AND output_index=?", task.ID, i).Count(&existing).Error; err != nil {
				return err
			}
			if existing > 0 {
				return nil
			}
			asset := Asset{ScopeID: task.ScopeID, StorageProfileID: object.ProfileID, ID: id, TaskID: task.ID, UserID: task.UserID, StorageBackend: object.Backend, StorageKey: object.Key, ContentType: object.MIME, ByteSize: object.Size, Width: object.Width, Height: object.Height}
			// Reuse a legacy image asset if its archive committed immediately before a worker upgrade.
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&asset).Error; err != nil {
				return err
			}
			row := outputRow{TaskID: task.ID, OutputIndex: i, AssetID: id, Role: item.Role, Name: item.Name, ZIndex: item.ZIndex}
			if item.Bounds != nil {
				raw, _ := json.Marshal(item.Bounds)
				value := string(raw)
				row.Bounds = &value
			}
			if err := tx.Create(&row).Error; err != nil {
				return err
			}
			return tx.Model(&platform.Reservation{}).Where("task_id=? AND asset_count>0", task.ID).Updates(map[string]any{"asset_count": gorm.Expr("asset_count-1"), "byte_size": gorm.Expr("GREATEST(1,byte_size-?)", int64(p.Resource.GeneratedImageMB)*1024*1024)}).Error
		})
		if err != nil {
			return err
		}
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, task.UserID); err != nil {
			return err
		}
		if err := scope.LockResources(tx, task.ScopeID); err != nil {
			return err
		}
		var current Task
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&current, "id=?", task.ID).Error; err != nil {
			return err
		}
		if current.Status != "saving" {
			return nil
		}
		var count int64
		if err := tx.Model(&outputRow{}).Where("task_id=?", task.ID).Count(&count).Error; err != nil {
			return err
		}
		if count != int64(len(checkpoint.Outputs)) {
			return errors.New("incomplete_image_outputs")
		}
		if err := platform.Release(tx, task.ID); err != nil {
			return err
		}
		if task.BillingProtocol > 0 {
			if e := credits.AdvanceExecutionTx(tx, "media:"+task.ID, "settled", "media_archived", nil); e != nil {
				return e
			}
		}
		fields := map[string]any{"status": "succeeded", "progress": 100,
			"completed_at": time.Now().UTC(), "error_code": ""}
		if task.Synchronous {
			fields["encrypted_result"] = nil
		}
		return tx.Model(&Task{}).Where("id=? AND status='saving'", task.ID).Updates(fields).Error
	})
}

func (s *Service) prepareImageOutput(ctx context.Context, task Task, saved runtimeSnapshot,
	item apimart.ImageOutput, data []byte, id string, p platform.Policy) (storage.Object, error) {
	var err error
	if saved.ImageOperation != nil && saved.ImageOperation.Input.Kind == "expand" {
		data, err = s.expandResult(ctx, task.ScopeID, *saved.ImageOperation, data)
	} else if saved.Emotion != nil {
		data, err = s.emotionResult(ctx, task.ScopeID, *saved.Emotion, data)
	} else if saved.Repaint != nil {
		data, err = s.repaintResult(ctx, task.ScopeID, *saved.Repaint, data)
	}
	if err != nil {
		return storage.Object{}, err
	}
	info, err := storage.Inspect(data)
	if err != nil {
		return storage.Object{}, err
	}
	if int64(len(data)) > int64(p.Resource.GeneratedImageMB)*1024*1024 {
		return storage.Object{}, platform.ErrQuota
	}
	if err := validateImageAlpha(saved, item, info.MIME, data); err != nil {
		return storage.Object{}, err
	}
	// Operation expansion intentionally resizes the generated background before restoring the original.
	resized := saved.Emotion != nil || saved.ImageOperation != nil && saved.ImageOperation.Input.Kind == "expand"
	if item.Size != "" && !resized && item.Size != fmt.Sprintf("%dx%d", info.Width, info.Height) {
		return storage.Object{}, storage.ErrInvalid
	}
	if saved.Protocol != nil && saved.Protocol.OpenAIImage && saved.Protocol.Parameters["background"] != "" &&
		info.MIME != "image/jpeg" {
		var params map[string]any
		if json.Unmarshal([]byte(task.ParametersJSON), &params) != nil {
			return storage.Object{}, storage.ErrInvalid
		}
		if params[saved.Protocol.Parameters["background"]] == "opaque" {
			data, err = opaqueImageOutput(data)
			if err != nil {
				return storage.Object{}, err
			}
			if int64(len(data)) > int64(p.Resource.GeneratedImageMB)*1024*1024 {
				return storage.Object{}, platform.ErrQuota
			}
		}
	}
	data, err = adaptArchivedImage(data, task.ImageTemplateJSON)
	if err != nil {
		return storage.Object{}, err
	}
	limit := int64(p.Resource.GeneratedImageMB) * 1024 * 1024
	return s.Storage.PutImageOutput(ctx, task.StorageProfileID, id, data, saved.ImageOutput, limit)
}

func validateImageAlpha(saved runtimeSnapshot, item apimart.ImageOutput, mime string, data []byte) error {
	if saved.ImageOperation == nil {
		return nil
	}
	kind := saved.ImageOperation.Input.Kind
	needsOpaque := saved.orderedLayers() && item.Role == "base"
	needsAlpha := (kind == "cutout" || kind == "layers") && item.Role == "foreground" || kind == "layer-redraw"
	if !needsAlpha && !needsOpaque {
		return nil
	}
	if mime != "image/png" {
		return storage.ErrInvalid
	}
	decoded, _, err := image.Decode(bytes.NewReader(data))
	if err != nil || needsAlpha && !transparentContent(decoded) {
		return storage.ErrInvalid
	}
	if needsOpaque {
		img, ok := decoded.(interface{ Opaque() bool })
		if !ok || !img.Opaque() {
			return storage.ErrInvalid
		}
	}
	return nil
}

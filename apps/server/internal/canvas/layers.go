package canvas

import (
	"gorm.io/gorm"
)

type ImageLayer struct {
	ID           string  `json:"id"`
	AssetID      string  `json:"assetId"`
	Name         string  `json:"name"`
	X            float64 `json:"x"`
	Y            float64 `json:"y"`
	Width        float64 `json:"width"`
	Height       float64 `json:"height"`
	Rotation     float64 `json:"rotation"`
	Opacity      float64 `json:"opacity"`
	FlipX        bool    `json:"flipX"`
	FlipY        bool    `json:"flipY"`
	Visible      bool    `json:"visible"`
	RedrawNodeID string  `json:"redrawNodeId,omitempty"`
}
type LayerComposition struct {
	Version int          `json:"version"`
	TaskID  string       `json:"taskId"`
	Width   int          `json:"width"`
	Height  int          `json:"height"`
	Layers  []ImageLayer `json:"layers"`
}

func LayerCompositionOK(doc *LayerComposition) bool {
	if doc == nil || doc.Version != 1 || !validID(doc.TaskID) || doc.Width < 1 || doc.Height < 1 || doc.Width > 4096 || doc.Height > 4096 || doc.Width*doc.Height > 4194304 || len(doc.Layers) < 1 || len(doc.Layers) > 17 {
		return false
	}
	seen := map[string]bool{}
	for _, l := range doc.Layers {
		if !validID(l.ID) || !validID(l.AssetID) || seen[l.ID] || !nameOK(l.Name) || !finite(l.X, 2) || !finite(l.Y, 2) || !finite(l.Width, 4) || !finite(l.Height, 4) || l.Width < .001 || l.Height < .001 || !finite(l.Rotation, 360) || !finite(l.Opacity, 1) || l.Opacity < 0 || l.RedrawNodeID != "" && !validID(l.RedrawNodeID) {
			return false
		}
		seen[l.ID] = true
	}
	return true
}
func validateLayerRefs(tx *gorm.DB, user string, doc *LayerComposition) error {
	var outputs []struct {
		AssetID, Role string
		Width, Height int
	}
	if err := tx.Table("image_task_outputs o").Select("o.asset_id,o.role,a.width,a.height").Joins("JOIN image_tasks t ON t.id=o.task_id").Joins("JOIN image_assets a ON a.id=o.asset_id").Where("o.task_id=? AND t.scope_id=? AND t.status='succeeded' AND t.image_operation->>'kind' IN ('cutout','layers')", doc.TaskID, user).Order("o.output_index").Scan(&outputs).Error; err != nil {
		return err
	}
	if len(outputs) < 2 || outputs[0].Role != "base" || doc.Layers[0].ID != outputs[0].AssetID || doc.Layers[0].AssetID != outputs[0].AssetID || doc.Width != outputs[0].Width || doc.Height != outputs[0].Height {
		return ErrInvalid
	}
	allowed := map[string]bool{}
	for _, o := range outputs {
		allowed[o.AssetID] = true
	}
	for i, l := range doc.Layers {
		if !allowed[l.ID] {
			return ErrInvalid
		}
		if i > 0 {
			var count int64
			if err := tx.Table("image_assets").Where("id=? AND scope_id=? AND content_type='image/png'", l.AssetID, user).Count(&count).Error; err != nil {
				return err
			}
			if count != 1 {
				return ErrInvalid
			}
		}
	}
	return nil
}

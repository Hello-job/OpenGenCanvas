package assets

import (
	"context"
	"encoding/json"
	"gorm.io/gorm"
	"image"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/storage"
	"reflect"
)

// Rasterization runs in the browser. Bind its frozen document to the authoritative saved
// node under the same canvas lock as ordinary saves, and reuse the owned upload receipt.
func (s *Service) UploadComposition(ctx context.Context, user string, in UploadInput, data []byte) (Asset, error) {
	if !canvas.LayerCompositionOK(in.Composition) {
		return Asset{}, ErrInvalid
	}
	return s.upload(ctx, user, in, data, "composition\x00", func(tx *gorm.DB, _ image.Image, info storage.Info, _ Asset) error {
		var row struct{ Data string }
		if err := tx.Table("canvas_nodes").Select("data").Where("canvas_id=? AND id=?", in.CanvasID, in.NodeID).Take(&row).Error; err != nil {
			return err
		}
		var saved canvas.Data
		if json.Unmarshal([]byte(row.Data), &saved) != nil {
			return ErrInvalid
		}
		if !reflect.DeepEqual(saved.LayerComposition, in.Composition) {
			return canvas.ErrConflict
		}
		if info.Width != in.Composition.Width || info.Height != in.Composition.Height {
			return ErrInvalid
		}
		return nil
	})
}

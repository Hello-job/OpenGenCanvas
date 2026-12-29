package assets

import (
	"context"
	"gorm.io/gorm"
	"image"
	"opengencanvas.local/server/internal/storage"
)

// Repaint uses a full-sized reference PNG with transparent pixels marking the edit area.
// Keep tool-specific validation separate from the shared owned upload/receipt transaction.
func (s *Service) UploadRepaint(ctx context.Context, user string, in UploadInput, data []byte) (Asset, error) {
	return s.upload(ctx, user, in, data, "repaint\x00", validateRepaint)
}
func validateRepaint(_ *gorm.DB, decoded image.Image, info storage.Info, source Asset) error {
	if info.Width != source.Width || info.Height != source.Height {
		return ErrInvalid
	}
	transparent, retained := false, false
	for y := decoded.Bounds().Min.Y; y < decoded.Bounds().Max.Y; y++ {
		for x := decoded.Bounds().Min.X; x < decoded.Bounds().Max.X; x++ {
			_, _, _, a := decoded.At(x, y).RGBA()
			transparent = transparent || a == 0
			retained = retained || a > 0
			if transparent && retained {
				return nil
			}
		}
	}
	return ErrInvalid
}

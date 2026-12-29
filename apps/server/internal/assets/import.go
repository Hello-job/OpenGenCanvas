package assets

import (
	"context"
	"gorm.io/gorm"
	"image"
	"opengencanvas.local/server/internal/storage"
)

func (s *Service) UploadImage(ctx context.Context, user string, in UploadInput, data []byte) (Asset, error) {
	return s.upload(ctx, user, in, data, "import\x00", nil)
}

func (s *Service) UploadAnnotation(ctx context.Context, user string, in UploadInput, data []byte) (Asset, error) {
	return s.upload(ctx, user, in, data, "annotation\x00", func(_ *gorm.DB, _ image.Image, info storage.Info, source Asset) error {
		if info.Width != source.Width || info.Height != source.Height {
			return ErrInvalid
		}
		return nil
	})
}

package generation

import (
	"context"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
	"strings"
	"time"
)

type imageTemplateCover struct {
	AssetID   string `gorm:"primaryKey"`
	UserID    string
	CreatedAt time.Time
}

func (imageTemplateCover) TableName() string { return "image_template_cover_assets" }

var initialTemplateCovers = map[string]bool{
	"/image-templates/product-set.png":             true,
	"/image-templates/detail-page-v2.png":          true,
	"/image-templates/hot-seller-replicate-v2.png": true,
	"/image-templates/product-retouch-v2.png":      true,
	"/image-templates/product-recolor-v2.png":      true,
	"/image-templates/product-scene-v2.png":        true,
	"/image-templates/poster-v2.png":               true,
	// Imported revisions remain readable; new publications may reuse their existing covers.
	"/ecommerce-examples/detail-page-1-2-1.webp":        true,
	"/ecommerce-examples/hot-seller-replicate-1-2.webp": true,
	"/ecommerce-examples/product-retouch-1-2.webp":      true,
	"/ecommerce-examples/product-recolor-1-2.webp":      true,
	"/ecommerce-examples/product-set-1-3.webp":          true,
	"/image-styles/bauhaus.webp":                        true,
}

const templateCoverPrefix = "/api/v1/tools/image-generator/template-covers/"

func validateTemplateCover(tx *gorm.DB, url string) error {
	if initialTemplateCovers[url] {
		return nil
	}
	if !strings.HasPrefix(url, templateCoverPrefix) {
		return ErrInvalid
	}
	id := strings.TrimPrefix(url, templateCoverPrefix)
	if !validID(id) {
		return ErrInvalid
	}
	var count int64
	if err := tx.Model(&imageTemplateCover{}).Where("asset_id=?", id).Count(&count).Error; err != nil {
		return err
	}
	if count != 1 {
		return ErrNotFound
	}
	return nil
}
func (s *Service) UploadImageTemplateCover(
	ctx context.Context, actor, requestID string, data []byte,
) (assets.Asset, error) {
	var out assets.Asset
	info, err := storage.Inspect(data)
	if err != nil ||
		len(data) > 8*1024*1024 ||
		info.Width < 128 ||
		info.Height < 128 ||
		info.Width > 4096 ||
		info.Height > 4096 {
		return out, ErrInvalid
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.RequireAdmin(tx, actor); err != nil {
			return err
		}
		store := assets.Service{DB: tx, Storage: s.Storage}
		var err error
		out, err = store.UploadToolImage(ctx, actor, scope.PersonalID(actor), requestID, data)
		if err != nil {
			return err
		}
		return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&imageTemplateCover{AssetID: out.ID,
			UserID: actor}).Error
	})
	out.URL = templateCoverPrefix + out.ID
	return out, err
}
func (s *Service) ImageTemplateCover(ctx context.Context, actor, id string) (assets.Asset, error) {
	var out assets.Asset
	if !validID(id) {
		return out, ErrInvalid
	}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var mark imageTemplateCover
		if err := tx.First(&mark, "asset_id=?", id).Error; err != nil {
			return ErrNotFound
		}
		var count int64
		if err := tx.Model(&ImageTemplateRevision{}).Where("snapshot->>'previewUrl'=?",
			templateCoverPrefix+id).Count(&count).Error; err != nil {
			return err
		}
		if count == 0 {
			if err := platform.RequireAdmin(tx, actor); err != nil {
				return ErrNotFound
			}
		}
		return tx.First(&out, "id=?", id).Error
	})
	return out, err
}

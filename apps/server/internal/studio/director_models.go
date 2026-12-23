package studio

import (
	"encoding/json"
	"errors"
	"gorm.io/gorm"
)

// Immutable geometry belongs to the existing private asset store. Linked
// projects are only buckets; their document is never edited or exposed as a studio.
type DirectorModel struct {
	Asset  Asset  `json:"asset"`
	Source string `json:"source"`
}
type directorModelSource struct {
	AssetID    string `gorm:"primaryKey"`
	UserID     string
	RunID      string
	SourceHash string
	Source     string
}

func (directorModelSource) TableName() string { return "director_model_sources" }

func DirectorModelInput(tx *gorm.DB, user, assetID, projectID string) (DirectorModel, error) {
	var out DirectorModel
	if !ValidID(assetID) || !ValidID(projectID) {
		return out, ErrNotFound
	}
	e := tx.Table("studio_assets a").Select("a.*").Joins("JOIN studio_projects p ON p.id=a.project_id AND p.user_id=a.user_id").Where("a.id=? AND a.project_id=? AND a.user_id=? AND a.content_type='model/gltf-binary' AND p.director_canvas_id IS NOT NULL AND p.deleted_at IS NULL", assetID, projectID, user).Take(&out.Asset).Error
	if e != nil {
		return out, lookup(e)
	}
	var source directorModelSource
	e = tx.Where("asset_id=? AND user_id=?", assetID, user).First(&source).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		// Only an explicitly imported asset can omit the model-generation source.
		var imported directorModelImport
		e = tx.First(&imported, "asset_id=?", assetID).Error
	}
	if e != nil {
		return out, lookup(e)
	}
	out.Source = source.Source
	assetURL(&out.Asset)
	return out, nil
}

func DirectorRunModels(tx *gorm.DB, user, runID string) ([]DirectorModel, error) {
	sources := []directorModelSource{}
	if e := tx.Where("user_id=? AND run_id=?", user, runID).Find(&sources).Error; e != nil {
		return nil, e
	}
	out := []DirectorModel{}
	for _, source := range sources {
		var asset Asset
		if e := tx.First(&asset, "id=? AND user_id=?", source.AssetID, user).Error; e != nil {
			return nil, lookup(e)
		}
		assetURL(&asset)
		out = append(out, DirectorModel{Asset: asset, Source: source.Source})
	}
	return out, nil
}

func (s *Service) BuildDirectorModel(tx *gorm.DB, user, canvasID, nodeID, runID, source, image string) (DirectorModel, error) {
	var out DirectorModel
	hash := digest(source)
	var existing directorModelSource
	e := tx.First(&existing, "run_id=? AND source_hash=? AND user_id=?", runID, hash, user).Error
	if e == nil {
		var asset Asset
		if e = tx.First(&asset, "id=? AND user_id=?", existing.AssetID, user).Error; e != nil {
			return out, lookup(e)
		}
		return DirectorModelInput(tx, user, asset.ID, asset.ProjectID)
	}
	if !errors.Is(e, gorm.ErrRecordNotFound) {
		return out, e
	}
	var count int64
	if e = tx.Model(&directorModelSource{}).Where("run_id=?", runID).Count(&count).Error; e != nil {
		return out, e
	}
	if count >= 8 {
		return out, ErrInvalid
	}
	sandbox := s.Sandbox
	// Only the image digest frozen before accepting the model request is allowed.
	if len(image) != 71 || image[:7] != "sha256:" {
		return out, ErrUnavailable
	}
	sandbox.Image = image
	built, e := sandbox.Build(tx.Statement.Context, source)
	if e != nil {
		return out, e
	}
	info, e := InspectGLB(built.Bytes)
	if e != nil || info.Meshes == 0 {
		return out, ErrInvalid
	}
	p, e := directorAssetProject(tx, user, canvasID, nodeID)
	if e != nil {
		return out, e
	}
	asset, e := s.StoreAsset(tx, user, p.ID, "geometry.glb", built.Bytes)
	if e != nil {
		return out, e
	}
	if len(built.Bounds) == 6 {
		var metadata map[string]any
		if e = json.Unmarshal(asset.Metadata, &metadata); e != nil {
			return out, e
		}
		metadata["bounds"] = built.Bounds
		asset.Metadata = raw(metadata)
		if e = tx.Model(&Asset{}).Where("id=?", asset.ID).Update("metadata", asset.Metadata).Error; e != nil {
			return out, e
		}
	}
	ledger := directorModelSource{AssetID: asset.ID, UserID: user, RunID: runID, SourceHash: hash, Source: source}
	if e = tx.Create(&ledger).Error; e != nil {
		return out, e
	}
	return DirectorModel{Asset: asset, Source: source}, nil
}

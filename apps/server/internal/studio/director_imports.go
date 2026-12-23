package studio

import (
	"context"
	"crypto/sha256"
	"fmt"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type directorModelImport struct {
	AssetID string `gorm:"primaryKey"`
	Kind    string
}

func (directorModelImport) TableName() string { return "director_model_imports" }

func validImportKind(kind string) bool { return kind == "character" || kind == "prop" }

func (s *Service) DirectorImports(ctx context.Context, user, kind string, offset int) ([]Asset, error) {
	if !validImportKind(kind) || offset < 0 {
		return nil, ErrInvalid
	}
	out := []Asset{}
	err := s.DB.WithContext(ctx).Table("studio_assets a").Select("a.*").
		Joins("JOIN director_model_imports i ON i.asset_id=a.id").
		Joins("JOIN studio_projects p ON p.id=a.project_id AND p.user_id=a.user_id").
		Where("a.user_id=? AND i.kind=? AND p.deleted_at IS NULL AND p.director_canvas_id IS NOT NULL", user, kind).
		Order("a.created_at DESC,a.id DESC").Offset(offset).Limit(25).Find(&out).Error
	for i := range out {
		assetURL(&out[i])
	}
	return out, err
}

func directorAssetProject(tx *gorm.DB, user, canvasID, nodeID string) (Project, error) {
	p := Project{ID: NewID(), UserID: user, Name: "Director geometry", DirectorCanvasID: &canvasID,
		DirectorNodeID: &nodeID, Document: raw(EmptyDocument())}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&p).Error; err != nil {
		return Project{}, err
	}
	p = Project{}
	err := tx.Where("user_id=? AND director_canvas_id=? AND director_node_id=?", user, canvasID, nodeID).First(&p).Error
	return p, err
}

type DirectorImportInput struct {
	RequestID         string `json:"requestId"`
	CanvasID          string `json:"canvasId"`
	NodeID            string `json:"nodeId"`
	SessionID         string `json:"sessionId"`
	CanvasRevision    int64  `json:"canvasRevision"`
	LeaseGeneration   int64  `json:"leaseGeneration"`
	DocumentUpdatedAt string `json:"documentUpdatedAt"`
	Kind              string `json:"kind"`
}

func (s *Service) ImportDirectorModel(
	tx *gorm.DB, user string, in DirectorImportInput, name string, data []byte,
) (Asset, error) {
	var asset Asset
	if !validImportKind(in.Kind) || !ValidID(in.RequestID) || !strings.HasSuffix(strings.ToLower(name), ".glb") {
		return asset, ErrInvalid
	}
	project, err := directorAssetProject(tx, user, in.CanvasID, in.NodeID)
	if err != nil {
		return asset, err
	}
	hash := digest([]any{"director-import", in, name, fmt.Sprintf("%x", sha256.Sum256(data))})
	if ok, err := ReceiptResult(tx, user, project.ID, in.RequestID, hash, &asset); err != nil || ok {
		return asset, err
	}
	asset, err = s.storeAsset(tx, user, project.ID, name, data, true)
	if err != nil {
		return Asset{}, err
	}
	if err = tx.Create(&directorModelImport{AssetID: asset.ID, Kind: in.Kind}).Error; err != nil {
		return Asset{}, err
	}
	err = tx.Create(&Receipt{UserID: user, RequestID: in.RequestID, ProjectID: project.ID,
		InputHash: hash, Result: raw(asset)}).Error
	return asset, err
}

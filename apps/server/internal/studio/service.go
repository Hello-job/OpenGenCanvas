package studio

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
)

type Service struct {
	DB      *gorm.DB
	Storage *storage.Store
	Sandbox Sandbox
}

func NewID() string {
	var b [16]byte
	if _, e := rand.Read(b[:]); e != nil {
		panic(e)
	}
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	h := hex.EncodeToString(b[:])
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}
func raw(v any) json.RawMessage { b, _ := json.Marshal(v); return b }
func digest(v any) string       { h := sha256.Sum256(raw(v)); return hex.EncodeToString(h[:]) }
func lookup(e error) error {
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return ErrNotFound
	}
	return e
}
func LockProject(tx *gorm.DB, user, id string) (Project, error) {
	var p Project
	if !ValidID(id) {
		return p, ErrNotFound
	}
	e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=? AND user_id=? AND deleted_at IS NULL AND director_canvas_id IS NULL", id, user).First(&p).Error
	return p, lookup(e)
}
func (s *Service) List(ctx context.Context, user string) ([]Project, error) {
	out := []Project{}
	e := s.DB.WithContext(ctx).Select("id,user_id,name,revision,created_at,updated_at").Where("user_id=? AND deleted_at IS NULL AND director_canvas_id IS NULL", user).Order("updated_at DESC,id DESC").Limit(100).Find(&out).Error
	return out, e
}
func (s *Service) Create(ctx context.Context, user, id, name string) (Project, error) {
	var p Project
	if !ValidID(id) || !nameOK(name) {
		return p, ErrInvalid
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if e := platform.LockUser(tx, user); e != nil {
			return e
		}
		e := tx.Where("id=?", id).First(&p).Error
		if e == nil {
			if p.UserID != user || p.DeletedAt != nil || p.DirectorCanvasID != nil {
				return ErrNotFound
			}
			return nil
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		setting, e := platform.Read(tx)
		if e != nil {
			return e
		}
		if e = platform.Rate(tx, user, "studio-create", setting.Policy.Request.CanvasCreatePerMinute); e != nil {
			return e
		}
		var count int64
		if e = tx.Model(&Project{}).Where("user_id=? AND deleted_at IS NULL AND director_canvas_id IS NULL", user).Count(&count).Error; e != nil {
			return e
		}
		if setting.Policy.Resource.CanvasCount > 0 && count >= int64(setting.Policy.Resource.CanvasCount) {
			return platform.ErrQuota
		}
		p = Project{ID: id, UserID: user, Name: strings.TrimSpace(name), Document: raw(EmptyDocument())}
		return tx.Create(&p).Error
	})
	return p, e
}
func assetURL(a *Asset) { a.URL = "/api/v1/studios/" + a.ProjectID + "/assets/" + a.ID }
func (s *Service) Get(ctx context.Context, user, id string) (Detail, error) {
	result := Detail{Assets: []Asset{}}
	if !ValidID(id) {
		return result, ErrNotFound
	}
	e := s.DB.WithContext(ctx).Where("id=? AND user_id=? AND deleted_at IS NULL AND director_canvas_id IS NULL", id, user).First(&result.Project).Error
	if e != nil {
		return result, lookup(e)
	}
	e = s.DB.WithContext(ctx).Where("project_id=? AND user_id=?", id, user).Order("created_at,id").Find(&result.Assets).Error
	for i := range result.Assets {
		assetURL(&result.Assets[i])
	}
	return result, e
}
func (s *Service) Asset(ctx context.Context, user, project, id string) (Asset, error) {
	var a Asset
	if !ValidID(id) || !ValidID(project) {
		return a, ErrNotFound
	}
	e := s.DB.WithContext(ctx).Table("studio_assets a").Select("a.*").Joins("JOIN studio_projects p ON p.id=a.project_id AND p.user_id=a.user_id").Where("a.id=? AND a.user_id=? AND a.project_id=? AND p.deleted_at IS NULL", id, user, project).Take(&a).Error
	assetURL(&a)
	return a, lookup(e)
}
func ReceiptResult(tx *gorm.DB, user, project, request, inputHash string, out any) (bool, error) {
	var r Receipt
	e := tx.Where("user_id=? AND request_id=?", user, request).First(&r).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if e != nil {
		return false, e
	}
	if r.ProjectID != project || r.InputHash != inputHash {
		return false, ErrConflict
	}
	return true, json.Unmarshal(r.Result, out)
}
func (s *Service) Receipt(ctx context.Context, user, project, request string) (json.RawMessage, error) {
	if !ValidID(project) || !ValidID(request) {
		return nil, ErrNotFound
	}
	var r Receipt
	e := s.DB.WithContext(ctx).Table("studio_receipts r").Select("r.*").Joins("JOIN studio_projects p ON p.id=r.project_id AND p.user_id=r.user_id").Where("r.user_id=? AND r.project_id=? AND r.request_id=? AND p.deleted_at IS NULL", user, project, request).Take(&r).Error
	return r.Result, lookup(e)
}
func (s *Service) ValidateAssets(tx *gorm.DB, user, project string, d Document) error {
	ids := map[string]string{}
	if d.BaseAssetID != "" {
		ids[d.BaseAssetID] = "model/gltf-binary"
	}
	for _, e := range d.Entities {
		if e.AssetID != "" {
			ids[e.AssetID] = "model/gltf-binary"
		}
	}
	for _, id := range d.OutputIDs {
		ids[id] = "output"
	}
	for id, kind := range ids {
		var a Asset
		if e := tx.Where("id=? AND user_id=? AND project_id=?", id, user, project).First(&a).Error; e != nil {
			return lookup(e)
		}
		if kind == "output" {
			if a.ContentType == "model/gltf-binary" {
				return ErrInvalid
			}
		} else if a.ContentType != kind {
			return ErrInvalid
		}
	}
	return nil
}
func (s *Service) Save(ctx context.Context, user, project string, in SaveInput) (Project, error) {
	var p Project
	if !ValidID(in.RequestID) || in.BaseRevision < 0 || !nameOK(in.Name) || Validate(in.Document) != nil {
		return p, ErrInvalid
	}
	hash := digest(in)
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, e := LockProject(tx, user, project)
		if e != nil {
			return e
		}
		ok, e := ReceiptResult(tx, user, project, in.RequestID, hash, &p)
		if e != nil || ok {
			return e
		}
		if row.Revision != in.BaseRevision {
			return ErrConflict
		}
		if e = s.ValidateAssets(tx, user, project, in.Document); e != nil {
			return e
		}
		if len(in.Document.ActorTracks) > 0 {
			if e = s.ValidateCameraPlanTargets(tx, user, project, in.Document, CameraPlan{ActorTracks: in.Document.ActorTracks}); e != nil {
				return e
			}
		}
		row.Name = strings.TrimSpace(in.Name)
		row.Document = raw(in.Document)
		row.Revision++
		row.UpdatedAt = time.Now().UTC()
		if e = tx.Model(&Project{}).Where("id=? AND user_id=?", project, user).Updates(map[string]any{"name": row.Name, "document": row.Document, "revision": row.Revision, "updated_at": row.UpdatedAt}).Error; e != nil {
			return e
		}
		p = row
		return tx.Create(&Receipt{UserID: user, RequestID: in.RequestID, ProjectID: project, InputHash: hash, Result: raw(p)}).Error
	})
	return p, e
}
func (s *Service) Delete(ctx context.Context, user, id string, revision int64) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		p, e := LockProject(tx, user, id)
		if e != nil {
			return e
		}
		if p.Revision != revision {
			return ErrConflict
		}
		return tx.Model(&p).Update("deleted_at", time.Now().UTC()).Error
	})
}

func (s *Service) StoreAsset(tx *gorm.DB, user, project, name string, data []byte) (Asset, error) {
	return s.storeAsset(tx, user, project, name, data, false)
}

func (s *Service) storeAsset(
	tx *gorm.DB, user, project, name string, data []byte, requireMesh bool,
) (Asset, error) {
	var a Asset
	if !nameOK(name) || s.Storage == nil {
		return a, ErrInvalid
	}
	mime := "model/gltf-binary"
	metadata := json.RawMessage(`{}`)
	width, height := 0, 0
	if strings.HasSuffix(strings.ToLower(name), ".glb") {
		info, e := InspectGLB(data)
		if e != nil {
			return a, e
		}
		if requireMesh && info.Meshes == 0 {
			return a, ErrInvalid
		}
		metadata = raw(info)
	} else {
		info, e := storage.Inspect(data)
		if e != nil {
			return a, ErrInvalid
		}
		mime, width, height = info.MIME, info.Width, info.Height
	}
	if e := platform.LockUser(tx, user); e != nil {
		return a, e
	}
	setting, e := platform.Read(tx)
	if e != nil {
		return a, e
	}
	if e = platform.UploadMedia(tx, user, setting.Policy, int64(len(data))); e != nil {
		return a, e
	}
	profile, e := s.Storage.ActiveProfile(tx)
	if e != nil {
		return a, e
	}
	id := NewID()
	var obj storage.Object
	if mime == "model/gltf-binary" {
		obj, e = s.Storage.PutModelObject(tx.Statement.Context, profile, id, data)
	} else {
		obj, e = s.Storage.PutObject(tx.Statement.Context, profile, id, data, false)
	}
	if e != nil {
		return a, e
	}
	a = Asset{ID: id, UserID: user, ProjectID: project, Name: name, ContentType: mime, ByteSize: int64(len(data)), Width: width, Height: height, StorageProfileID: obj.ProfileID, StorageBackend: obj.Backend, StorageKey: obj.Key, Metadata: metadata}
	if e = tx.Create(&a).Error; e != nil {
		return Asset{}, e
	}
	assetURL(&a)
	return a, nil
}
func (s *Service) Upload(ctx context.Context, user, project, request, name string, data []byte) (Asset, error) {
	var a Asset
	if !ValidID(request) || len(data) > MaxAssetBytes {
		return a, ErrInvalid
	}
	hash := digest([]any{"upload", name, digest(data)})
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, e := LockProject(tx, user, project); e != nil {
			return e
		}
		ok, e := ReceiptResult(tx, user, project, request, hash, &a)
		if e != nil || ok {
			return e
		}
		a, e = s.StoreAsset(tx, user, project, name, data)
		if e != nil {
			return e
		}
		return tx.Create(&Receipt{UserID: user, RequestID: request, ProjectID: project, InputHash: hash, Result: raw(a)}).Error
	})
	return a, e
}
func (s *Service) Build(tx *gorm.DB, user, project, request, source string, revision int64) (BuildResult, error) {
	return s.BuildWithImage(tx, user, project, request, source, "", revision)
}
func (s *Service) BuildWithImage(tx *gorm.DB, user, project, request, source, image string, revision int64) (BuildResult, error) {
	return s.BuildWithCameraPlan(tx, user, project, request, source, image, revision, nil, nil)
}

func (s *Service) BuildWithCameraPlan(tx *gorm.DB, user, project, request, source, image string, revision int64, proposal *Document, plan *CameraPlan) (BuildResult, error) {
	var result BuildResult
	if !ValidID(request) {
		return result, ErrInvalid
	}
	p, e := LockProject(tx, user, project)
	if e != nil {
		return result, e
	}
	hash := digest([]any{"build", revision, source})
	if plan != nil {
		hash = digest([]any{"build", revision, source, plan, proposal})
	}
	ok, e := ReceiptResult(tx, user, project, request, hash, &result)
	if e != nil || ok {
		return result, e
	}
	if p.Revision != revision {
		return result, ErrConflict
	}
	if image == "" {
		image, e = s.Sandbox.ResolveImage(tx.Statement.Context)
		if e != nil {
			return result, e
		}
	}
	if len(image) != 71 || !strings.HasPrefix(image, "sha256:") {
		return result, ErrUnavailable
	}
	sandbox := s.Sandbox
	sandbox.Image = image
	built, e := sandbox.Build(tx.Statement.Context, source)
	if e != nil {
		return result, e
	}
	if plan != nil {
		if proposal == nil {
			return result, ErrInvalid
		}
		if err := ValidateCameraSubjects(*proposal, *plan, built.Bytes); err != nil {
			return result, err
		}
	}
	a, e := s.StoreAsset(tx, user, project, "scene.glb", built.Bytes)
	if e != nil {
		return result, e
	}
	result = BuildResult{Asset: a, Source: source, Duration: built.Duration}
	e = tx.Create(&Receipt{UserID: user, RequestID: request, ProjectID: project, InputHash: hash, Result: raw(result)}).Error
	return result, e
}

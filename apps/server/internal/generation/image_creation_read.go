package generation

import (
	"context"
	"encoding/base64"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/scope"
)

func legacyImageQuery(q *gorm.DB) *gorm.DB {
	return q.Where("NOT EXISTS (SELECT 1 FROM image_creation_slots cs WHERE cs.task_id=image_tasks.id)")
}

func (s *Service) ImageCreations(ctx context.Context, user string, in ImageToolQuery) (ImageCreationPage, error) {
	out := ImageCreationPage{Creations: []ImageCreation{}}
	if (in.DedicatedTool != "" && !isDedicatedImageTool(in.DedicatedTool)) ||
		(in.StudioProjectID != "" && !validID(in.StudioProjectID)) {
		return out, ErrInvalid
	}
	if len(in.Search) > 300 || len(in.Cursor) > 300 || (in.ProductTool != "" && !validProductTool(in.ProductTool)) {
		return out, ErrInvalid
	}
	before, id, err := parseToolCursor(in.Cursor)
	if err != nil {
		return out, err
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, user, in.ScopeID, scope.Read); err != nil {
			return err
		}
		q := tx.Where("scope_id=?", in.ScopeID)
		if in.StudioProjectID != "" {
			q = q.Where(`EXISTS (SELECT 1 FROM image_creation_versions v
 WHERE v.creation_id=image_creations.id AND v.number=1
 AND v.input->'creation'->>'studioProjectId' = ?)`, in.StudioProjectID)
		}
		if in.DedicatedTool != "" {
			q = q.Where(`(SELECT v.template_id FROM image_creation_versions v
 WHERE v.creation_id=image_creations.id ORDER BY v.number DESC LIMIT 1)=?`, in.DedicatedTool)
		}
		if in.ProductTool != "" {
			q = q.Where(`(SELECT v.template_snapshot->>'productTool' FROM image_creation_versions v
 WHERE v.creation_id=image_creations.id ORDER BY v.number DESC LIMIT 1)=?`, in.ProductTool)
		}
		if in.Search != "" {
			q = q.Where("strpos(lower(title),lower(?))>0", in.Search)
		}
		if id != "" {
			q = q.Where("updated_at<? OR (updated_at=? AND id<?)", before, before, id)
		}
		if err := q.Order("updated_at DESC,id DESC").Limit(25).Find(&out.Creations).Error; err != nil {
			return err
		}
		if len(out.Creations) > 24 {
			last := out.Creations[23]
			cursor := base64.RawURLEncoding.EncodeToString([]byte(last.UpdatedAt.UTC().Format(time.RFC3339Nano) + "|" +
				last.ID))
			out.NextCursor = &cursor
			out.Creations = out.Creations[:24]
		}
		return s.hydrateImageCreations(tx, user, out.Creations, true)
	})
	return out, err
}

func imageCreationRow(tx *gorm.DB, user, scopeID, id string, write bool) (ImageCreation, error) {
	var row ImageCreation
	if !validID(id) {
		return row, ErrInvalid
	}
	access := scope.Read
	if write {
		access = scope.Write
	}
	if _, err := scope.Resolve(tx, user, scopeID, access); err != nil {
		return row, err
	}
	q := tx.Where("id=? AND scope_id=?", id, scopeID)
	if write {
		q = q.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	err := q.First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return row, ErrNotFound
	}
	return row, err
}

func (s *Service) ImageCreation(ctx context.Context, user, scopeID, id string) (ImageCreation, error) {
	var out ImageCreation
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, err := imageCreationRow(tx, user, scopeID, id, false)
		if err != nil {
			return err
		}
		rows := []ImageCreation{row}
		if err := s.hydrateImageCreations(tx, user, rows, false); err != nil {
			return err
		}
		out = rows[0]
		return nil
	})
	return out, err
}

func (s *Service) hydrateImageCreations(
	tx *gorm.DB, user string, rows []ImageCreation, summary bool,
) error {
	if len(rows) == 0 {
		return nil
	}
	ids := make([]string, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.ID)
	}
	var versions []ImageCreationVersion
	q := tx.Where("creation_id IN ?", ids)
	if summary {
		q = q.Where(`number=(SELECT MAX(v.number) FROM image_creation_versions v
 WHERE v.creation_id=image_creation_versions.creation_id)
 OR id IN (SELECT final_version_id FROM image_creations WHERE id IN ?)
 OR number=(SELECT MAX(v.number) FROM image_creation_versions v WHERE v.creation_id=image_creation_versions.creation_id
 AND NOT EXISTS (SELECT 1 FROM image_creation_slots cs JOIN image_tasks t ON t.id=cs.task_id
 WHERE cs.version_id=v.id AND t.status<>'succeeded'))`, ids)
	}
	if err := q.Order("number DESC").Find(&versions).Error; err != nil {
		return err
	}
	if err := s.hydrateImageVersions(tx, user, versions); err != nil {
		return err
	}
	byID := map[string][]ImageCreationVersion{}
	for _, v := range versions {
		byID[v.CreationID] = append(byID[v.CreationID], v)
	}
	for i := range rows {
		rows[i].Versions = byID[rows[i].ID]
		if rows[i].Versions == nil {
			rows[i].Versions = []ImageCreationVersion{}
		}
		if rows[i].FinalVersionID == nil {
			for _, v := range rows[i].Versions {
				if imageVersionComplete(v) {
					id := v.ID
					rows[i].FinalVersionID = &id
					break
				}
			}
		}
	}
	return nil
}

func (s *Service) hydrateImageVersions(tx *gorm.DB, user string, versions []ImageCreationVersion) error {
	ids := []string{}
	for _, v := range versions {
		ids = append(ids, v.ID)
	}
	if len(ids) == 0 {
		return nil
	}
	var slots []imageCreationSlot
	if err := tx.Where("version_id IN ?", ids).Order("position ASC").Find(&slots).Error; err != nil {
		return err
	}
	taskIDs := []string{}
	for _, slot := range slots {
		taskIDs = append(taskIDs, slot.TaskID)
	}
	tasks := []Task{}
	if err := tx.Where("id IN ?", taskIDs).Find(&tasks).Error; err != nil {
		return err
	}
	views, err := s.views(tx, user, tasks)
	if err != nil {
		return err
	}
	byID := map[string]Task{}
	for _, task := range views {
		byID[task.ID] = task
	}
	byVersion := map[string][]Task{}
	for _, slot := range slots {
		task, ok := byID[slot.TaskID]
		if !ok {
			return ErrNotFound
		}
		byVersion[slot.VersionID] = append(byVersion[slot.VersionID], task)
	}
	for i := range versions {
		if err := versions[i].decode(); err != nil {
			return err
		}
		versions[i].Tasks = byVersion[versions[i].ID]
		refs, err := draftReferences(tx, versions[i].Input.ScopeID, versions[i].Input.InputAssetIDs)
		if err != nil {
			return err
		}
		versions[i].References = refs
	}
	return nil
}

func imageVersionComplete(v ImageCreationVersion) bool {
	if len(v.Tasks) == 0 {
		return false
	}
	for _, task := range v.Tasks {
		if task.Status != "succeeded" || task.Result == nil {
			return false
		}
	}
	return true
}

func toolImageHistoryQuery(q *gorm.DB, in ImageToolQuery) *gorm.DB {
	q = productHistoryQuery(q, in.ProductSet, in.ProductTool)
	if in.Legacy {
		return legacyImageQuery(q)
	}
	return q
}

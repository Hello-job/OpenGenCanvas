package generation

import (
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/scope"
)

func creationSlotSelected(input ImageToolInput, position int) bool {
	if input.Creation == nil || len(input.Creation.Slots) == 0 {
		return true
	}
	for _, slot := range input.Creation.Slots {
		if slot == position {
			return true
		}
	}
	return false
}

func validateCreationTemplate(tx *gorm.DB, input ImageToolInput) (ImageTemplate, error) {
	c := input.Creation
	if c == nil {
		return ImageTemplate{}, nil
	}
	if !validID(c.ID) || c.Revision < 0 {
		return ImageTemplate{}, ErrInvalid
	}
	if c.StudioProjectID != "" {
		if input.ProductSet == nil {
			return ImageTemplate{}, ErrInvalid
		}
		if err := studioProjectScope(tx, input.ScopeID, c.StudioProjectID); err != nil {
			return ImageTemplate{}, err
		}
	}
	template, err := imageTemplate(tx, c.TemplateID)
	if err != nil {
		return template, err
	}
	if template.Revision != c.TemplateRevision {
		return template, ErrStyleChanged
	}
	tool := ""
	if input.ProductSet != nil {
		tool = input.ProductSet.Tool
		if tool == "" {
			tool = "product-set"
		}
	}
	if template.ProductTool != tool {
		return template, ErrInvalid
	}
	previous := 0
	for _, slot := range c.Slots {
		if slot <= previous || slot > input.Count {
			return template, ErrInvalid
		}
		previous = slot
	}
	return template, nil
}

func (s *Service) prepareImageCreation(tx *gorm.DB, user string, input ImageToolInput) (*ImageCreation, error) {
	if input.Creation == nil {
		return nil, nil
	}
	template, err := validateCreationTemplate(tx, input)
	if err != nil {
		return nil, err
	}
	if _, err := scope.Resolve(tx, user, input.ScopeID, scope.Write); err != nil {
		return nil, err
	}
	c := input.Creation
	var row ImageCreation
	err = tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "id=?", c.ID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		if c.Revision != 0 || c.BaseVersionID != "" || len(c.Slots) > 0 {
			return nil, ErrConflict
		}
		title := []rune(strings.TrimSpace(input.Prompt))
		if len(title) > 60 {
			title = title[:60]
		}
		row = ImageCreation{ID: c.ID, ScopeID: input.ScopeID, UserID: user, Title: string(title)}
		if row.Title == "" {
			row.Title = template.Name
		}
		return &row, tx.Create(&row).Error
	}
	if err != nil {
		return nil, err
	}
	if row.ScopeID != input.ScopeID {
		return nil, ErrNotFound
	}
	if err := checkCreationProject(tx, row.ID, c.StudioProjectID); err != nil {
		return nil, err
	}
	if c.Revision != row.Revision {
		return nil, ErrConflict
	}
	var base ImageCreationVersion
	if !validID(c.BaseVersionID) {
		return nil, ErrInvalid
	}
	if err := tx.First(&base, "id=? AND creation_id=?", c.BaseVersionID, row.ID).Error; err != nil {
		return nil, ErrNotFound
	}
	if err := base.decode(); err != nil {
		return nil, err
	}
	if len(c.Slots) > 0 && (base.Input.Count != input.Count || base.TemplateID != c.TemplateID ||
		!reflect.DeepEqual(base.Input.ProductSet, input.ProductSet) || base.Input.Creation == nil ||
		!reflect.DeepEqual(base.Input.Creation.Targets, c.Targets)) {
		return nil, ErrConflict
	}
	return &row, nil
}

func checkCreationProject(tx *gorm.DB, creationID, projectID string) error {
	if projectID == "" {
		return nil
	}
	var first ImageCreationVersion
	if err := tx.Select("input").Where("creation_id=? AND number=1", creationID).Take(&first).Error; err != nil {
		return err
	}
	var initial ImageToolInput
	if err := json.Unmarshal([]byte(first.InputJSON), &initial); err != nil {
		return err
	}
	if initial.Creation == nil || initial.Creation.StudioProjectID != projectID {
		return ErrConflict
	}
	return nil
}

func (s *Service) appendImageVersion(
	tx *gorm.DB, user string, input ImageToolInput, row *ImageCreation, tasks []Task,
) error {
	if row == nil {
		return nil
	}
	template, err := validateCreationTemplate(tx, input)
	if err != nil {
		return err
	}
	var number int
	if err := tx.Model(&ImageCreationVersion{}).Where("creation_id=?", row.ID).
		Select("COALESCE(MAX(number),0)").Scan(&number).Error; err != nil {
		return err
	}
	raw, err := json.Marshal(input)
	if err != nil {
		return err
	}
	frozen, err := json.Marshal(template)
	if err != nil {
		return err
	}
	version := ImageCreationVersion{ID: newID(), CreationID: row.ID, Number: number + 1, UserID: user,
		RequestID: input.RequestID, TemplateID: template.ID, TemplateJSON: string(frozen), InputJSON: string(raw)}
	if input.Creation.BaseVersionID != "" {
		version.ParentID = &input.Creation.BaseVersionID
	}
	if err := tx.Create(&version).Error; err != nil {
		return err
	}
	slots, err := versionSlots(tx, input, version.ID, tasks)
	if err != nil {
		return err
	}
	if err := tx.Create(&slots).Error; err != nil {
		return err
	}
	return tx.Model(row).Updates(map[string]any{"revision": row.Revision + 1, "updated_at": time.Now().UTC()}).Error
}

func versionSlots(tx *gorm.DB, input ImageToolInput, versionID string, tasks []Task) ([]imageCreationSlot, error) {
	inherited := map[int]string{}
	if input.Creation.BaseVersionID != "" && len(input.Creation.Slots) > 0 {
		var old []imageCreationSlot
		if err := tx.Where("version_id=?", input.Creation.BaseVersionID).Find(&old).Error; err != nil {
			return nil, err
		}
		if len(old) != input.Count {
			return nil, ErrConflict
		}
		for _, slot := range old {
			inherited[slot.Position] = slot.TaskID
		}
	}
	slots := make([]imageCreationSlot, 0, input.Count)
	index := 0
	for position := 1; position <= input.Count; position++ {
		id := inherited[position]
		if creationSlotSelected(input, position) {
			if index >= len(tasks) {
				return nil, ErrInvalid
			}
			id = tasks[index].ID
			index++
		}
		if id == "" {
			return nil, ErrInvalid
		}
		slots = append(slots, imageCreationSlot{VersionID: versionID, Position: position, TaskID: id})
	}
	return slots, nil
}

func attachCreationBatch(tx *gorm.DB, user string, batch *ImageToolBatch) error {
	var v ImageCreationVersion
	err := tx.Select("id,creation_id,input").Where("user_id=? AND request_id=?", user, batch.RequestID).First(&v).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	batch.CreationID, batch.VersionID = v.CreationID, v.ID
	var source ImageToolInput
	if json.Unmarshal([]byte(v.InputJSON), &source) != nil || source.Creation == nil {
		return ErrInvalid
	}
	batch.CreationRevision = source.Creation.Revision + 1
	return nil
}

// Resolve only the published revision under the same lock as version acceptance.
func imageTemplatePrompt(tx *gorm.DB, input ImageToolInput) (string, string, error) {
	if input.Creation == nil {
		return "", "", nil
	}
	t, err := validateCreationTemplate(tx, input)
	if err != nil {
		return "", "", err
	}
	if len(input.InputAssetIDs) < t.MinReferences ||
		(t.MaxReferences > 0 && len(input.InputAssetIDs) > t.MaxReferences) {
		return "", "", ErrInvalid
	}
	reference := input.Creation.RemakeReference
	if err := validateImageTargets(input); err != nil {
		return "", "", err
	}
	if t.ID == imageRemakeTemplate.ID || t.ID == "image-makeover" {
		if reference == nil || reference.AssetID != input.InputAssetIDs[0] || len(reference.Preset) > 80 ||
			input.Style != nil || input.Count != 1 {
			return "", "", ErrInvalid
		}
	} else if reference != nil {
		return "", "", ErrInvalid
	}
	prefix, err := imageTemplatePrefix(t, input.Creation.Values)
	if err != nil {
		return "", "", err
	}
	raw, err := json.Marshal(ImageTemplateTaskSnapshot{
		ImageTemplate: t, Values: input.Creation.Values, RemakeReference: reference,
	})
	return prefix, string(raw), err
}

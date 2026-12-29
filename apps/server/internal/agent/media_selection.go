package agent

import (
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/models"
)

// Missing image/video preferences allow skill runs to use the published catalog.
// Explicit empty lists, follow-ups, fixed canvas plans and audio remain opt-in.
func (o MediaOptions) allowsSkillDefaults(kind string) bool {
	if o.Canvas != nil || o.Followup != nil {
		return false
	}
	return kind == "image" && o.Image == nil && o.ImageModels == nil ||
		kind == "video" && o.Video == nil && o.VideoModels == nil
}

func (o *MediaOptions) addSkillCandidates(catalog []models.PublicModel) {
	for _, kind := range []string{"image", "video"} {
		if !o.allowsSkillDefaults(kind) {
			continue
		}
		var candidates []MediaSelection
		for _, model := range catalog {
			if !model.CanGenerate || model.Kind != kind || model.MinVideos > 0 ||
				(kind == "video" && o.Context == nil && model.MinImages > 0) ||
				(kind == "image" && o.ReferenceImageID != "" && (model.MinImages > 1 || model.MaxImages < 1)) {
				continue
			}
			candidates = append(candidates, MediaSelection{ID: model.ID, Revision: model.Revision})
		}
		if len(candidates) > 0 {
			if kind == "image" {
				o.ImageModels = &candidates
			} else {
				o.VideoModels = &candidates
			}
		}
	}
}

// Resolve ties in catalog order. Only matching revisions accepted at the start
// of this run are eligible, even if another model has since been published.
func matchSkillModel(catalog []models.PublicModel, options MediaOptions, in mediaToolInput, images int) string {
	for _, model := range catalog {
		if model.Kind != in.Kind || !model.CanGenerate {
			continue
		}
		for _, candidate := range options.selections(in.Kind) {
			if candidate.ID != model.ID || candidate.Revision != model.Revision {
				continue
			}
			params := mediaQueryParameters(model, options, in.Parameters)
			applyImageParameters(in.Kind, candidate, params)
			if model.SupportsSelection(params, images, 0) {
				return model.ID
			}
			break
		}
	}
	return ""
}

// A present empty list disables the kind. Absent lists retain the old single-model contract.
func (o MediaOptions) selections(kind string) []MediaSelection {
	list, legacy := o.ImageModels, o.Image
	if kind == "audio" {
		if o.AudioModels != nil {
			return *o.AudioModels
		}
		return nil
	}
	if kind != "image" && kind != "video" {
		return nil
	}
	if kind == "video" {
		list, legacy = o.VideoModels, o.Video
	}
	if list != nil {
		return *list
	}
	if legacy != nil {
		return []MediaSelection{*legacy}
	}
	return nil
}

func (o MediaOptions) validateMediaSelection(
	kind string, selection MediaSelection, catalog []models.PublicModel,
) error {
	for _, model := range catalog {
		if model.ID != selection.ID || model.Kind != kind || !model.CanGenerate {
			continue
		}
		if o.ImageModels == nil && kind == "image" && o.ReferenceImageID != "" &&
			(model.MinImages > 1 || model.MaxImages < 1 || model.MinVideos > 0) {
			return ErrInvalid
		}
		if o.Context == nil && kind == "video" && (model.MinImages > 0 || model.MinVideos > 0) {
			return ErrInvalid
		}
		if model.Revision != selection.Revision {
			return ErrConflict
		}
		return nil
	}
	return ErrInvalid
}

func (s *Service) selectedMediaModels(tx *gorm.DB, options MediaOptions) ([]models.PublicModel, error) {
	selected := append(options.selections("image"), options.selections("video")...)
	selected = append(selected, options.selections("audio")...)
	result := []models.PublicModel{}
	if len(selected) == 0 {
		return result, nil
	}
	catalog, err := s.Models.WithDB(tx).Public(tx.Statement.Context)
	if err != nil {
		return nil, err
	}
	for _, selection := range selected {
		for _, model := range catalog {
			if model.ID == selection.ID && model.Revision == selection.Revision && model.CanGenerate {
				result = append(result, model)
				break
			}
		}
	}
	if len(result) != len(selected) {
		return nil, ErrConflict
	}
	return result, nil
}

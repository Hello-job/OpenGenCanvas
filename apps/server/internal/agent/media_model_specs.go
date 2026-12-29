package agent

import (
	"encoding/json"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/models"
)

type mediaModelSummary struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Kind        string            `json:"kind"`
	ImageRatios []string          `json:"imageRatios,omitempty"`
	Parameters  map[string]string `json:"parameters,omitempty"`
}

func mediaModelSummaries(catalog []models.PublicModel, options MediaOptions) []mediaModelSummary {
	summaries := make([]mediaModelSummary, 0, len(catalog))
	for _, model := range catalog {
		summary := mediaModelSummary{ID: model.ID, Name: model.Name, Kind: model.Kind,
			ImageRatios: imageSizingFor(model).ratios()}
		for _, selection := range options.selections(model.Kind) {
			if selection.ID == model.ID {
				summary.Parameters = selection.ImageParameters.values()
				break
			}
		}
		summaries = append(summaries, summary)
	}
	return summaries
}

func mediaModelDiscovery() toolDefinition {
	return toolDefinition{"list_available_models", "查询可用模型",
		"Find eligible media models by kind within the user's choices or the enabled skill candidates. " +
			"Returns identifiers, locked settings and imageRatios for pixel-size models. " +
			"For a capability question, pass the relevant modelId, parameters or reference counts. " +
			"Use field with modelId to list compatible choices for one parameter, such as quality at a given size. " +
			"Other parameters use locked settings or defaults. This does not generate media.",
		object(map[string]any{
			"kind":    map[string]any{"type": "string", "enum": []string{"image", "video", "audio"}},
			"modelId": map[string]any{"type": "string", "format": "uuid"},
			"field":   map[string]any{"type": "string", "maxLength": 64},
			"parameters": map[string]any{
				"type":                 "object",
				"additionalProperties": map[string]any{"type": []string{"string", "number", "boolean"}},
			},
			"referenceImages": map[string]any{"type": "integer", "minimum": 0},
			"referenceVideos": map[string]any{"type": "integer", "minimum": 0},
			"offset":          map[string]any{"type": "integer", "minimum": 0},
		})}
}

type mediaModelQuery struct {
	Kind            string         `json:"kind"`
	ModelID         string         `json:"modelId"`
	Field           string         `json:"field"`
	Parameters      map[string]any `json:"parameters"`
	ReferenceImages *int           `json:"referenceImages"`
	ReferenceVideos *int           `json:"referenceVideos"`
	Offset          int            `json:"offset"`
}

func (query mediaModelQuery) validKind() bool {
	return query.Kind == "" || query.Kind == "image" || query.Kind == "video" || query.Kind == "audio"
}

func (s *Service) discoverMediaModels(tx *gorm.DB, run Run, args json.RawMessage) (any, string, error) {
	var query mediaModelQuery
	if decodeArgs(args, &query) != nil ||
		!query.validKind() ||
		(query.ModelID != "" && !validID(query.ModelID)) || len(query.Field) > 64 || query.Offset < 0 ||
		(query.Offset != 0 && query.Field == "") || (query.Field != "" && query.ModelID == "") ||
		(query.ReferenceImages != nil && *query.ReferenceImages < 0) ||
		(query.ReferenceVideos != nil && *query.ReferenceVideos < 0) {
		return nil, "invalid_tool_arguments", nil
	}
	var snap snapshot
	if err := s.Models.OpenExecution(run.ID, run.EncryptedSnapshot, &snap); err != nil {
		return nil, "", err
	}
	catalog := snap.MediaModels
	if !settledMediaRuntime(snap.RuntimeRevision) && snap.RuntimeRevision != asynchronousMediaRevision {
		var err error
		catalog, err = s.selectedMediaModels(tx, run.MediaOptions)
		if err != nil {
			return nil, "", err
		}
	}
	matches := make([]models.PublicModel, 0, len(catalog))
	needsMatch := len(query.Parameters) != 0 || query.ReferenceImages != nil || query.ReferenceVideos != nil
	for _, model := range catalog {
		if (query.Kind != "" && query.Kind != model.Kind) || (query.ModelID != "" && query.ModelID != model.ID) {
			continue
		}
		if query.Field != "" {
			choices, code := mediaModelChoices(model, run.MediaOptions, query)
			return choices, code, nil
		}
		if !needsMatch || query.supports(model, mediaQueryParameters(model, run.MediaOptions, query.Parameters)) {
			matches = append(matches, model)
		}
	}
	if query.Field != "" {
		return nil, "media_model_not_selected", nil
	}
	return map[string]any{"media": mediaModelSummaries(matches, run.MediaOptions)}, "", nil
}

func mediaModelChoices(model models.PublicModel, options MediaOptions, query mediaModelQuery) (any, string) {
	const pageSize = 24
	for _, field := range model.Fields {
		if field.Key != query.Field {
			continue
		}
		if field.Kind != "choices" {
			return map[string]any{"modelId": model.ID, "field": field.Key, "checkExactValue": true}, ""
		}
		parameters := mediaQueryParameters(model, options, query.Parameters)
		values := make([]any, 0, pageSize)
		matches := 0
		for _, option := range field.Options {
			parameters[field.Key] = option.Value
			if !query.supports(model, parameters) {
				continue
			}
			matches++
			if matches <= query.Offset {
				continue
			}
			if len(values) == pageSize {
				return map[string]any{
					"modelId":    model.ID,
					"field":      field.Key,
					"values":     values,
					"nextOffset": query.Offset + pageSize,
				}, ""
			}
			values = append(values, option.Value)
		}
		return map[string]any{"modelId": model.ID, "field": field.Key, "values": values}, ""
	}
	return nil, "invalid_tool_arguments"
}

func mediaQueryParameters(model models.PublicModel, options MediaOptions, overrides map[string]any) map[string]any {
	parameters := make(map[string]any, len(model.Fields))
	for _, field := range model.Fields {
		parameters[field.Key] = field.Default
	}
	for _, selection := range options.selections(model.Kind) {
		if selection.ID == model.ID {
			applyImageParameters(model.Kind, selection, parameters)
			break
		}
	}
	// Invalid combinations keep the unsupported keys and fail SupportsSelection.
	overrides, _ = imageSizingFor(model).resolve(overrides, false)
	for key, value := range overrides {
		parameters[key] = value
	}
	return parameters
}

func (query mediaModelQuery) supports(model models.PublicModel, parameters map[string]any) bool {
	images, videos := -1, -1
	if query.ReferenceImages != nil {
		images = *query.ReferenceImages
	}
	if query.ReferenceVideos != nil {
		videos = *query.ReferenceVideos
	}
	return model.SupportsSelection(parameters, images, videos)
}

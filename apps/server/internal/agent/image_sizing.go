package agent

import (
	"maps"

	"opengencanvas.local/server/internal/models"
)

// Pixel-size models publish the mapping. Never infer it from a model name or
// from prose in the prompt, which can also describe references or a video.
type imageSizing struct {
	options           []models.Option
	defaultResolution string
}

func imageSizingFor(model models.PublicModel) imageSizing {
	var sizing imageSizing
	if model.Kind != "image" {
		return sizing
	}
	for _, field := range model.Fields {
		switch field.Key {
		case "ratio", "resolution":
			return imageSizing{} // Native parameters, including user locks.
		case "size":
			for _, option := range field.Options {
				if option.ImageSize != nil {
					sizing.options = field.Options
					if option.Value == field.Default {
						sizing.defaultResolution = option.ImageSize.Resolution
					}
				}
			}
		}
	}
	return sizing
}

func (s imageSizing) ratios() []string {
	var ratios []string
	for _, option := range s.options {
		if p := option.ImageSize; p != nil && p.Resolution == s.defaultResolution {
			ratios = append(ratios, p.Ratio)
		}
	}
	return ratios
}

// Resolve before applying model defaults. Leave explicit pixel sizes to the
// normal model validator, including custom sizes and provider auto mode.
func (s imageSizing) resolve(params map[string]any, requireSize bool) (map[string]any, bool) {
	if len(s.options) == 0 {
		return params, true
	}
	ratio, hasRatio := params["ratio"]
	resolution, hasResolution := params["resolution"]
	_, hasSize := params["size"]
	if !hasRatio {
		return params, !hasResolution && (hasSize || !requireSize)
	}
	if hasSize {
		return params, false
	}
	if !hasResolution {
		resolution = s.defaultResolution
	}
	for _, option := range s.options {
		p := option.ImageSize
		if p != nil && p.Ratio == ratio && p.Resolution == resolution {
			resolved := maps.Clone(params)
			delete(resolved, "ratio")
			delete(resolved, "resolution")
			resolved["size"] = option.Value
			return resolved, true
		}
	}
	return params, false
}

package agent

import "opengencanvas.local/server/internal/models"

// ImageParameters are user choices, frozen with the accepted run. An absent
// pointer on historical runs retains their original generation behavior.
type ImageParameters struct {
	// Only previously accepted runs may carry a frozen background. New runs use the node setting.
	Background string `json:"background,omitempty"`
	Resolution string `json:"resolution,omitempty"`
	Ratio      string `json:"ratio,omitempty"`
}

func (p *ImageParameters) values() map[string]string {
	values := map[string]string{}
	if p != nil {
		if p.Background != "" {
			values["background"] = p.Background
		}
		if p.Resolution != "" {
			values["resolution"] = p.Resolution
		}
		if p.Ratio != "" {
			values["ratio"] = p.Ratio
		}
	}
	return values
}

func freezeImageSelections(options *MediaOptions, catalog []models.PublicModel) error {
	selected := append([]MediaSelection(nil), options.selections("image")...)
	for i := range selected {
		for _, model := range catalog {
			if model.ID != selected[i].ID || model.Kind != "image" {
				continue
			}
			parameters, err := freezeImageParameters(selected[i].ImageParameters, model)
			if err != nil {
				return err
			}
			selected[i].ImageParameters = parameters
			break
		}
	}
	if options.ImageModels != nil {
		// Preserve explicit [] rather than serializing it as null.
		if selected == nil {
			selected = []MediaSelection{}
		}
		options.ImageModels = &selected
	} else if len(selected) == 1 {
		options.Image = &selected[0]
	}
	return nil
}

func freezeImageParameters(input *ImageParameters, model models.PublicModel) (*ImageParameters, error) {
	values := input.values()
	delete(values, "background")
	result := &ImageParameters{}
	for _, field := range model.Fields {
		var dest *string
		switch field.Key {
		case "resolution":
			dest = &result.Resolution
		case "ratio":
			dest = &result.Ratio
		default:
			continue
		}
		value := values[field.Key]
		if value == "" {
			value, _ = field.Default.(string)
		}
		valid := false
		for _, option := range field.Options {
			if option.Value == value && field.Kind == "choices" {
				valid = true
				break
			}
		}
		if !valid || value == "" || len(value) > 64 {
			return nil, ErrInvalid
		}
		*dest = value
		delete(values, field.Key)
	}
	if len(values) != 0 {
		return nil, ErrInvalid
	}
	return result, nil
}

// Apply after merging node and tool parameters: the user's frozen image choices
// are authoritative, even when the agent supplies conflicting values.
func applyImageParameters(kind string, selection MediaSelection, parameters map[string]any) {
	if kind != "image" {
		return
	}
	for key, value := range selection.ImageParameters.values() {
		parameters[key] = value
	}
}

package apimart

import (
	"encoding/json"
	"strings"
	"unicode"

	"opengencanvas.local/server/internal/models"
)

type DirectoryModel struct {
	ID                     string                       `json:"id"`
	DisplayName            string                       `json:"displayName,omitempty"`
	ModelType              string                       `json:"modelType,omitempty"`
	SupportedEndpointTypes []string                     `json:"supportedEndpointTypes,omitempty"`
	DefaultParameters      map[string]string            `json:"defaultParameters,omitempty"`
	Options                map[string][]directoryOption `json:"options,omitempty"`
	SupportsImages         *bool                        `json:"supportsImages,omitempty"`
	MinImages              *int                         `json:"minImages,omitempty"`
	MaxImages              *int                         `json:"maxImages,omitempty"`
}

type directoryOption struct {
	Value string `json:"value"`
	Label string `json:"label,omitempty"`
}

type directoryWireModel struct {
	ID            string                     `json:"id"`
	Name          string                     `json:"name"`
	DisplayName   string                     `json:"display_name"`
	GeminiDisplay string                     `json:"displayName"`
	Type          string                     `json:"model_type"`
	Category      string                     `json:"category"`
	Endpoints     []string                   `json:"supported_endpoint_types"`
	Methods       []string                   `json:"supportedGenerationMethods"`
	Defaults      map[string]json.RawMessage `json:"default_parameters"`
	Options       map[string]json.RawMessage `json:"options"`
	Supports      *bool                      `json:"supports_images"`
	MinImages     *int                       `json:"min_images"`
	MaxImages     *int                       `json:"max_images"`
	Parameters    *struct {
		Schema struct {
			Properties map[string]directoryParameter `json:"properties"`
		} `json:"input_schema"`
	} `json:"parameters"`
}

type directoryParameter struct {
	Default json.RawMessage   `json:"default"`
	Enum    []json.RawMessage `json:"enum"`
}

var directoryParameterNames = []struct{ wire, public string }{
	{"aspect_ratio", "aspectRatio"}, {"duration_seconds", "durationSeconds"}, {"resolution", "resolution"},
}

func (m directoryWireModel) view(conn models.RuntimeConnection) DirectoryModel {
	view := DirectoryModel{ID: m.ID, DisplayName: directoryText(m.DisplayName, conn),
		SupportsImages: m.Supports,
		MinImages:      directoryImageLimit(m.MinImages), MaxImages: directoryImageLimit(m.MaxImages),
		DefaultParameters: map[string]string{}, Options: map[string][]directoryOption{}}
	if view.DisplayName == "" {
		view.DisplayName = directoryText(m.GeminiDisplay, conn)
	}
	for _, name := range []string{m.Type, m.Category} {
		switch strings.ToLower(name) {
		case "text", "image", "video", "audio", "embedding":
			view.ModelType = strings.ToLower(name)
		case "chat", "llm":
			view.ModelType = "text"
		}
		if view.ModelType != "" {
			break
		}
	}
	for _, field := range directoryParameterNames {
		def, values := m.options(field.wire, conn)
		if def != "" {
			view.DefaultParameters[field.public] = def
		}
		if len(values) != 0 {
			view.Options[field.public] = values
		}
	}
	seen := map[string]bool{}
	for _, endpoint := range append(m.Endpoints, m.Methods...) {
		value := directoryText(endpoint, conn)
		if value != "" && !seen[value] && len(view.SupportedEndpointTypes) < 32 {
			seen[value] = true
			view.SupportedEndpointTypes = append(view.SupportedEndpointTypes, value)
		}
	}
	return view
}

func (m directoryWireModel) options(field string, conn models.RuntimeConnection) (string, []directoryOption) {
	var choices []json.RawMessage
	def := m.Defaults[field]
	_ = json.Unmarshal(m.Options[field], &choices)
	if m.Parameters != nil {
		property := m.Parameters.Schema.Properties[field]
		if def == nil {
			def = property.Default
		}
		if choices == nil {
			choices = property.Enum
		}
	}
	seen := map[string]bool{}
	var out []directoryOption
	for _, item := range choices {
		var option directoryOption
		if json.Unmarshal(item, &option) != nil {
			option.Value = directoryScalar(item)
		}
		option.Value = directoryText(option.Value, conn)
		option.Label = directoryText(option.Label, conn)
		if option.Value != "" && !seen[option.Value] {
			seen[option.Value] = true
			out = append(out, option)
		}
		if len(out) == 32 {
			break
		}
	}
	return directoryText(directoryScalar(def), conn), out
}

func directoryScalar(raw json.RawMessage) string {
	var value string
	if json.Unmarshal(raw, &value) == nil {
		return value
	}
	var number json.Number
	if json.Unmarshal(raw, &number) == nil {
		return string(number)
	}
	return ""
}

func directoryText(value string, conn models.RuntimeConnection) string {
	value = strings.TrimSpace(value)
	if len(value) > 256 || strings.ContainsFunc(value, unicode.IsControl) ||
		containsDirectoryCredential(value, conn.APIKey) {
		return ""
	}
	for _, secret := range conn.Headers {
		if containsDirectoryCredential(value, secret) {
			return ""
		}
	}
	return value
}

func containsDirectoryCredential(value, secret string) bool {
	return secret != "" && (value == secret || len(secret) >= 8 && strings.Contains(value, secret))
}

func directoryImageLimit(value *int) *int {
	if value != nil && (*value < 0 || *value > 100) {
		return nil
	}
	return value
}

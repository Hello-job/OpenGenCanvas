package models

import (
	"embed"
	"encoding/json"
	"sync"
)

//go:embed catalog.json apimart_catalog.json curated_catalog.json audio_catalog.json
//go:embed metaso_catalog.json
var catalogFiles embed.FS

type Option struct {
	ImageSize *ImageSizePreset `json:"imageSize,omitempty"`
	Value     any              `json:"value"`
	Label     string           `json:"label"`
}

type ImageSizePreset struct {
	Ratio      string `json:"ratio"`
	Resolution string `json:"resolution"`
}
type Field struct {
	Key     string   `json:"key"`
	Label   string   `json:"label"`
	Default any      `json:"default"`
	Kind    string   `json:"kind"`
	Options []Option `json:"options,omitempty"`
	Visual  string   `json:"visual,omitempty"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
	Step    *float64 `json:"step,omitempty"`
	Unit    string   `json:"unit,omitempty"`
}
type ParameterRule struct {
	When    map[string]any   `json:"when"`
	Allowed map[string][]any `json:"allowed"`
}
type PublicModel struct {
	GatewayModelID         string              `json:"gatewayModelId,omitempty"`
	VideoTaskModes         []string            `json:"videoTaskModes,omitempty"`
	SupportsSeedanceDraft  bool                `json:"supportsSeedanceDraft,omitempty"`
	SupportsAudioReference bool                `json:"supportsAudioReference,omitempty"`
	Availability           *PublicAvailability `json:"availability,omitempty"`
	Tags                   []string            `json:"tags,omitempty"`
	PriceTiers             []PublicPrice       `json:"priceTiers,omitempty"`

	Variants             []SelectionVariant `json:"variants,omitempty"`
	Selection            string             `json:"selection,omitempty"`
	ChannelLabel         string             `json:"channelLabel,omitempty"`
	SupportsVideoRetake  bool               `json:"supportsVideoRetake,omitempty"`
	AvatarMode           string             `json:"avatarMode,omitempty"`
	MaxCanvasOutputs     int                `json:"maxCanvasOutputs,omitempty"`
	InputImageRole       string             `json:"inputImageRole,omitempty"`
	SupportsVoiceLibrary bool               `json:"supportsVoiceLibrary,omitempty"`
	SupportsVoiceCloning bool               `json:"supportsVoiceCloning,omitempty"`
	PromptLimit          int                `json:"promptLimit,omitempty"`
	AudioMode            string             `json:"audioMode,omitempty"`
	ImageOperations      []string           `json:"imageOperations,omitempty"`
	ID                   string             `json:"id"`
	Revision             string             `json:"revision"`
	Name                 string             `json:"name"`
	Description          string             `json:"description,omitempty"`
	Icon                 string             `json:"icon,omitempty"`
	Kind                 string             `json:"kind"`
	Fields               []Field            `json:"fields"`
	Rules                []ParameterRule    `json:"rules,omitempty"`
	CanGenerate          bool               `json:"canGenerate"`
	MinImages            int                `json:"minImages"`
	MaxImages            int                `json:"maxImages"`
	MinVideos            int                `json:"minVideos"`
	MaxVideos            int                `json:"maxVideos"`
	UnavailableReason    string             `json:"unavailableReason,omitempty"`
}
type Template struct {
	PublicModel
	TokenMetering bool           `json:"tokenMetering,omitempty"`
	Provider      string         `json:"provider"`
	UpstreamModel string         `json:"upstreamModel,omitempty"`
	Adapter       string         `json:"adapter"`
	Source        string         `json:"source"`
	Execution     *MediaProtocol `json:"execution,omitempty"`
	ChatPresets   []ChatPreset   `json:"chatPresets,omitempty"`
}

type ChatPreset struct {
	ID       string     `json:"id"`
	Name     string     `json:"name"`
	Provider string     `json:"provider"`
	Config   ChatConfig `json:"config"`
}

var loadCatalog = sync.OnceValue(func() []Template {
	data, _ := catalogFiles.ReadFile("catalog.json")
	var result []Template
	if err := json.Unmarshal(data, &result); err != nil {
		panic("invalid embedded model catalog")
	}
	data, _ = catalogFiles.ReadFile("apimart_catalog.json")
	var media []Template
	if json.Unmarshal(data, &media) != nil {
		panic("invalid APIMart catalog")
	}
	result = append(result, media...)
	data, _ = catalogFiles.ReadFile("audio_catalog.json")
	var audio []Template
	if json.Unmarshal(data, &audio) != nil {
		panic("invalid audio catalog")
	}
	result = append(result, audio...)
	data, _ = catalogFiles.ReadFile("metaso_catalog.json")
	var metaso []Template
	if json.Unmarshal(data, &metaso) != nil {
		panic("invalid Metaso catalog")
	}
	result = append(result, metaso...)
	result = append(result, viduAvatarTemplate())
	result = append(result,
		gptImage26Template("flare", "GPT Image 2.6 Flare", "openai-images-flare-v5"),
		gptImage26Template("sunburst", "GPT Image 2.6 Sunburst", "openai-images-sunburst-v1"),
	)
	// Each canvas output is an individually metered task. Reviewed image models allow
	// up to four tasks in a single canvas action, independently of the provider n field.
	for i := range result {
		if result[i].Kind == "image" && result[i].MaxCanvasOutputs == 0 && executable(result[i]) {
			result[i].MaxCanvasOutputs = 4
		}
	}
	return append(result, Template{
		PublicModel: PublicModel{ID: ChatTemplateID, Revision: "1", Name: "OpenAI 兼容推理", Kind: "chat", Fields: []Field{}},
		Provider:    "openai-compatible", Adapter: "openai-chat-completions",
		Source: "https://platform.openai.com/docs/api-reference/chat",
	})
})

// Catalog returns a new outer slice; embedded definitions are immutable.
func Catalog() []Template { return append([]Template(nil), loadCatalog()...) }

func template(id string) (Template, bool) {
	for _, t := range loadCatalog() {
		if t.ID == id {
			return t, true
		}
	}
	return Template{}, false
}

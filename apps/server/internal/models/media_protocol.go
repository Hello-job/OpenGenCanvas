package models

import (
	"reflect"
	"slices"
)

const ArkVideoPath = "/contents/generations/tasks"
const GeminiVideoPath = "/models"

// MediaProtocol is maintained with the embedded vendor templates, never supplied by a task caller.
// A copy is sealed into each accepted job so later catalogue edits cannot change its request.
type MediaProtocol struct {
	Manifest               *Manifest         `json:"manifest,omitempty"`
	ChatImage              bool              `json:"chatImage,omitempty"`
	OpenAIImage            bool              `json:"openaiImage,omitempty"`
	AvatarMode             string            `json:"avatarMode,omitempty"`
	VoiceLibrary           bool              `json:"voiceLibrary,omitempty"`
	VoiceCloning           bool              `json:"voiceCloning,omitempty"`
	DefaultVoice           string            `json:"defaultVoice,omitempty"`
	AudioMode              string            `json:"audioMode,omitempty"`
	OrderedLayers          bool              `json:"orderedLayers,omitempty"`
	ImageOperations        []string          `json:"imageOperations,omitempty"`
	Path                   string            `json:"path"`
	Parameters             map[string]string `json:"parameters"`
	Defaults               map[string]any    `json:"defaults"`
	ImageField             string            `json:"imageField"`
	ImageRole              string            `json:"imageRole,omitempty"`
	VideoField             string            `json:"videoField,omitempty"`
	ReferenceVideoTaskType string            `json:"referenceVideoTaskType,omitempty"`
	MinVideos              int               `json:"minVideos"`
	MaxVideos              int               `json:"maxVideos"`
	MinImages              int               `json:"minImages"`
	MaxImages              int               `json:"maxImages"`
	PromptLimit            int               `json:"promptLimit"`
	UploadImages           bool              `json:"uploadImages"`
	UnavailableReason      string            `json:"unavailableReason,omitempty"`
}

func (p *MediaProtocol) SynchronousImage() bool {
	return p != nil && (p.ChatImage || p.OpenAIImage)
}

func executable(t Template) bool {
	return t.Execution != nil && t.Execution.UnavailableReason == "" &&
		((t.Execution.Manifest != nil && t.Adapter == "manifest-"+t.Kind) ||
			(t.Kind == "image" && (t.Adapter == "apimart-images" || t.Execution.SynchronousImage())) ||
			(t.Kind == "video" && (t.Adapter == "apimart-videos" || t.Adapter == "metaso-h3" ||
				t.Adapter == "vidu-s2-avatar" || t.Adapter == "ark-videos" || t.Adapter == "gemini-veo")) ||
			(t.Kind == "audio" && (t.Adapter == "apimart-audio" || t.Adapter == "minimax-speech")))
}

// H3 reference images have supplier limits in addition to the platform's aggregate byte budget.
func (e MediaTarget) ValidateImage(width, height int, size int64) error {
	if e.Runtime.Provider != "metaso" {
		return nil
	}
	if width < 256 || height < 256 || width > 5760 || height > 5760 ||
		float64(width)/float64(height) < 0.4 || float64(width)/float64(height) > 2.5 ||
		size > 30*1024*1024 {
		return ErrInvalid
	}
	return nil
}

func (e MediaTarget) ValidateInput(prompt string, images, videos int) error {
	p := e.Protocol
	if p == nil || p.UnavailableReason != "" || images < p.MinImages || images > p.MaxImages || videos < p.MinVideos || videos > p.MaxVideos || len([]rune(prompt)) > p.PromptLimit {
		return ErrInvalid
	}
	return nil
}

// Cross-field constraints supplement enum/range validation. No parameter is silently rewritten.
func validateMediaCombination(t Template, p map[string]any) error {
	if !t.AllowsCombination(p) {
		return ErrInvalid
	}
	return nil
}

// AllowsCombination checks constraints whose condition and constrained field are specified.
// Pricing tiers can bind a subset of fields. Generation validates all fields before this check.
func (m PublicModel) AllowsCombination(p map[string]any) bool {
	for _, rule := range m.Rules {
		matches := true
		for key, value := range rule.When {
			if !reflect.DeepEqual(p[key], value) {
				matches = false
				break
			}
		}
		if !matches {
			continue
		}
		for key, options := range rule.Allowed {
			v, specified := p[key]
			if specified && !slices.ContainsFunc(options, func(o any) bool { return reflect.DeepEqual(o, v) }) {
				return false
			}
		}
	}
	return true
}

package models

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// CustomMedia binds an upstream ID to a server-owned media protocol.
type CustomMedia struct {
	Manifest          *Manifest              `json:"manifest,omitempty"`
	Protocol          string                 `json:"protocol,omitempty"`
	AudioMode         string                 `json:"audioMode,omitempty"`
	ReportsTokenUsage bool                   `json:"reportsTokenUsage,omitempty"`
	UpstreamModel     string                 `json:"upstreamModel"`
	Source            string                 `json:"source"`
	PromptLimit       int                    `json:"promptLimit"`
	Parameters        []CustomMediaParameter `json:"parameters"`
	Rules             []ParameterRule        `json:"rules,omitempty"`
	ImageField        string                 `json:"imageField,omitempty"`
	MinImages         int                    `json:"minImages,omitempty"`
	MaxImages         int                    `json:"maxImages,omitempty"`
}

type CustomMediaParameter struct {
	Key     string `json:"key"`
	Target  string `json:"target"`
	Label   string `json:"label"`
	Values  []any  `json:"values"`
	Default any    `json:"default"`
}

var mediaIdentifier = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_]{0,63}$`)
var mediaModelID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9:/_.-]{0,255}$`)
var mediaOption = regexp.MustCompile(`^[\pL\pN][\pL\pN _.:+×-]{0,99}$`)

func validMediaKey(key string) bool {
	if !mediaIdentifier.MatchString(key) {
		return false
	}
	switch strings.ToLower(key) {
	case "model", "prompt", "n", "count", "batch_size", "num_images", "num_outputs", "stream",
		"url", "image_urls", "image_url", "image_with_roles", "first_frame_image", "video_url", "video_urls",
		"constructor", "prototype", "tostring", "valueof", "hasownproperty":
		return false
	}
	return true
}

func validMediaValue(value any) bool {
	switch v := value.(type) {
	case bool:
		return true
	case string:
		return mediaOption.MatchString(v)
	case float64:
		return finite(v) && v >= -1e9 && v <= 1e9
	default:
		return false
	}
}

func (c CustomMedia) fields() ([]Field, map[string]string, error) {
	if c.Parameters == nil || len(c.Parameters) > 24 || len(c.Rules) > 64 {
		return nil, nil, ErrInvalid
	}
	fields := make([]Field, 0, len(c.Parameters))
	targets := map[string]bool{}
	mapping := map[string]string{}
	for _, p := range c.Parameters {
		if !validMediaKey(p.Key) || !validMediaKey(p.Target) || !ValidName(strings.TrimSpace(p.Label)) ||
			mapping[p.Key] != "" || targets[p.Target] || len(p.Values) == 0 || len(p.Values) > 128 {
			return nil, nil, ErrInvalid
		}
		targets[p.Target], mapping[p.Key] = true, p.Target
		f := Field{Key: p.Key, Label: p.Label, Kind: "choices", Default: p.Default}
		seen := map[any]bool{}
		for _, v := range p.Values {
			if !validMediaValue(v) || seen[v] {
				return nil, nil, ErrInvalid
			}
			seen[v] = true
			f.Options = append(f.Options, Option{Value: v, Label: fmt.Sprint(v)})
		}
		if !validMediaValue(p.Default) || !seen[p.Default] {
			return nil, nil, ErrInvalid
		}
		if p.Key == "ratio" {
			f.Visual = "ratio"
		}
		fields = append(fields, f)
	}
	return fields, mapping, nil
}

func (c CustomMedia) validRules() bool {
	allows := func(key string, value any) bool {
		return validMediaValue(value) && slices.ContainsFunc(c.Parameters, func(p CustomMediaParameter) bool {
			return p.Key == key && slices.Contains(p.Values, value)
		})
	}
	for _, rule := range c.Rules {
		if len(rule.When) == 0 || len(rule.Allowed) == 0 {
			return false
		}
		for k, v := range rule.When {
			if !allows(k, v) {
				return false
			}
		}
		for k, values := range rule.Allowed {
			if len(values) == 0 || len(values) > 128 {
				return false
			}
			for _, v := range values {
				if !allows(k, v) {
					return false
				}
			}
		}
	}
	return true
}

func (c CustomMedia) validImages() bool {
	switch c.ImageField {
	case "":
		return c.MinImages == 0 && c.MaxImages == 0
	case "first_frame_image", "image_url":
		return c.MinImages >= 0 && c.MinImages <= 1 && c.MaxImages == 1
	case "image_urls":
		return c.MinImages >= 0 && c.MaxImages >= 1 && c.MaxImages <= 16 && c.MinImages <= c.MaxImages
	default:
		return false
	}
}

func (c CustomMedia) definition(id string) (Template, bool) {
	parts := strings.SplitN(id, ":", 3)
	if len(parts) < 2 || parts[0] != "custom" || (parts[1] != "image" && parts[1] != "video" && parts[1] != "audio") ||
		!mediaModelID.MatchString(c.UpstreamModel) || (len(parts) == 3 && parts[2] != c.UpstreamModel) ||
		strings.TrimSpace(c.Source) == "" || len(c.Source) > 1024 || c.PromptLimit < 1 || c.PromptLimit > 100000 ||
		!c.validImages() {
		return Template{}, false
	}
	fields, mapping, err := c.fields()
	if err != nil || !c.validRules() {
		return Template{}, false
	}
	raw, err := json.Marshal(c)
	if err != nil {
		return Template{}, false
	}
	hash := sha256.Sum256(raw)
	kind := parts[1]
	if !c.validAudio(kind) {
		return Template{}, false
	}
	t := Template{
		PublicModel: PublicModel{ID: "custom:" + kind + ":" + c.UpstreamModel, Kind: kind, Name: c.UpstreamModel,
			Revision: "custom-" + hex.EncodeToString(hash[:16]), Fields: fields, Rules: c.Rules},
		Source: c.Source, Provider: "apimart", UpstreamModel: c.UpstreamModel, Adapter: "apimart-" + kind + "s",
		Execution: &MediaProtocol{Path: "/" + kind + "s/generations", Parameters: mapping, PromptLimit: c.PromptLimit,
			ImageField: c.ImageField, MinImages: c.MinImages, MaxImages: c.MaxImages},
	}
	if (c.Manifest != nil) != (c.Protocol == "manifest") {
		return Template{}, false
	}
	switch c.Protocol {
	case "manifest":
		if !c.applyManifest(&t) {
			return Template{}, false
		}
	case "", "apimart":
	case "chat-image":
		if kind != "image" || len(fields) != 0 || len(c.Rules) != 0 || c.ImageField != "" || c.ReportsTokenUsage {
			return Template{}, false
		}
		t.Provider = "openai-compatible"
		t.Adapter = "chat-image"
		t.Execution = &MediaProtocol{ChatImage: true, Path: "/chat/completions", PromptLimit: c.PromptLimit}
	default:
		return Template{}, false
	}
	if kind == "image" {
		t.MaxCanvasOutputs = 4
	}
	return t, true
}

func (c CustomMedia) applyManifest(t *Template) bool {
	kind := t.Kind
	if c.Manifest.BinaryAudioMIME() != "" && (kind != "audio" || c.AudioMode != "tts") {
		return false
	}
	if !c.validManifest() || (c.Manifest.VideosField != "" || c.Manifest.AudioField != "") && kind != "video" {
		return false
	}
	t.Provider = "manifest"
	t.Execution.Path = c.Manifest.SubmitPath
	t.Execution.Manifest = c.Manifest
	t.SupportsAudioReference = c.Manifest.AudioField != ""
	t.Execution.UploadImages = c.Manifest.Upload != nil
	t.Execution.AudioMode = c.AudioMode
	t.AudioMode = c.AudioMode
	t.Adapter = "manifest-" + kind
	if c.Manifest.VideosField != "" {
		t.Execution.VideoField = "video_urls"
		t.Execution.MinVideos, t.Execution.MaxVideos = c.Manifest.MinVideos, c.Manifest.MaxVideos
	}
	return true
}

func (c CustomMedia) validAudio(kind string) bool {
	if kind != "audio" {
		return c.AudioMode == ""
	}
	return c.Protocol == "manifest" && c.ImageField == "" &&
		(c.AudioMode == "tts" || c.AudioMode == "music" || c.AudioMode == "soundEffect")
}

func (row Published) baseDefinition() (Template, bool) {
	if row.TemplateID == GatewayImageTemplateID {
		return gatewayImageTemplate(), true
	}
	if row.CustomMedia != nil {
		return row.CustomMedia.definition(row.TemplateID)
	}
	return template(row.TemplateID)
}

// The binding selects the wire protocol. A channel can serve chat and media together.
func compatibleChannel(provider string, t Template) bool {
	return t.Provider == provider || t.Kind == "chat" || strings.HasPrefix(t.ID, "custom:") ||
		provider == "openai-compatible" && t.Provider == "apimart"
}

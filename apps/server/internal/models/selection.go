package models

import (
	"reflect"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// A variant is one public combination. It contains no channel identifiers or prices.
// Empty restrictions mean the corresponding public field has its entire published domain.
type SelectionVariant struct {
	Images int                          `json:"images"`
	Videos int                          `json:"videos"`
	Fields map[string]ParameterOverride `json:"fields,omitempty"`
}

func ContainsValue(allowed []any, value any) bool {
	return slices.ContainsFunc(allowed, func(x any) bool { return reflect.DeepEqual(x, value) })
}

func (v SelectionVariant) accepts(p map[string]any, images, videos int) bool {
	if images >= 0 && images != v.Images || videos >= 0 && videos != v.Videos {
		return false
	}
	for key, o := range v.Fields {
		if o.Allowed != nil && !ContainsValue(o.Allowed, p[key]) {
			return false
		}
		if o.Min != nil && o.Max != nil {
			x, ok := p[key].(float64)
			if !ok || x < *o.Min || x > *o.Max {
				return false
			}
		}
	}
	return true
}

func (m PublicModel) SupportsSelection(p map[string]any, images, videos int) bool {
	if images >= 0 && (images < m.MinImages || images > m.MaxImages) ||
		videos >= 0 && (videos < m.MinVideos || videos > m.MaxVideos) || ValidateParameters(m, p) != nil {
		return false
	}
	return len(m.Variants) == 0 || slices.ContainsFunc(m.Variants, func(v SelectionVariant) bool {
		return v.accepts(p, images, videos)
	})
}

type Presentation struct {
	Icon        string `json:"icon,omitempty"`
	Description string `json:"description,omitempty"`
	SortOrder   int    `json:"sortOrder,omitempty"`
}

func (p Presentation) Valid() bool {
	if p.SortOrder < 0 || p.SortOrder > 1000000 || utf8.RuneCountInString(p.Description) > 200 ||
		strings.IndexFunc(p.Description, unicode.IsControl) >= 0 {
		return false
	}
	if p.Icon == "" {
		return true
	}
	return slices.Contains(strings.Fields("deepseek claude nanobanana gemini qwen zai kimi hailuo minimax grok "+
		"seed doubao jimeng bytedance flux kling sora google vidu midjourney hunyuan microsoft wan alibaba "+
		"happyhorse pixverse skywork suno elevenlabs krea runway xiaomimimo stepfun openai"), p.Icon)
}

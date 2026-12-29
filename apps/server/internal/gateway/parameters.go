package gateway

import (
	"math"
	"net/url"
	"opengencanvas.local/server/internal/models"
	"reflect"
	"strconv"
)

func ValidField(f models.Field, v any) bool {
	if f.Kind == "choices" {
		for _, o := range f.Options {
			if reflect.DeepEqual(o.Value, v) {
				return true
			}
		}
		return false
	}
	n, ok := v.(float64)
	if !ok || math.IsNaN(n) || math.IsInf(n, 0) || f.Min == nil || f.Max == nil || f.Step == nil {
		return false
	}
	return n >= *f.Min && n <= *f.Max && math.Abs((n-*f.Min) / *f.Step - math.Round((n-*f.Min) / *f.Step)) < 1e-8
}
func BillableActions(m models.PublicModel) []string {
	if m.Kind == "chat" {
		return []string{"inference", "compaction", "memory_extraction"}
	}
	out := []string{"generation"}
	if m.Kind == "video" && m.MaxVideos > 0 {
		out = append(out, "video_reference")
	}
	out = append(out, m.ImageOperations...)
	if m.SupportsVoiceCloning {
		out = append(out, "voice_clone")
	}
	return out
}
func APIMartSpec(model string, parameters map[string]any) url.Values {
	spec := url.Values{"model": {model}}
	for _, key := range []string{"resolution", "size", "quality", "duration", "n"} {
		switch value := parameters[key].(type) {
		case string:
			if key == "duration" {
				if n, err := strconv.Atoi(value); err != nil || n < 1 || n > 3600 {
					continue
				}
			}
			spec.Set(key, value)
		case float64:
			spec.Set(key, strconv.FormatFloat(value, 'f', -1, 64))
		}
	}
	return spec
}

package gateway

import (
	"reflect"
	"slices"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/newapi"
)

func ProgramSchema(m models.PricingDefinition) metering.Schema {
	s := metering.Schema{Request: metering.Facts{"request": "1"}, Tokens: m.ReportsTokens()}
	if m.OpenAIImage {
		s.Fields = newapi.ImageMeters()
	}
	if m.CustomMedia != nil && m.CustomMedia.Manifest != nil {
		s.Fields = m.CustomMedia.Manifest.Meters
	}
	if m.Kind != "chat" && m.MaxVideos > 0 {
		s.Request["reference_seconds"] = "2"
	}
	if m.Kind != "chat" && m.MaxImages > 0 {
		s.Request["images"] = "1"
	}
	if m.Kind == "audio" && m.AudioMode == "tts" {
		s.Request["characters"] = "100"
	}
	for _, field := range m.Fields {
		if field.Key == "duration" {
			s.Request["duration"] = "5"
		}
		numeric := true
		for _, o := range field.Options {
			switch o.Value.(type) {
			case float64, bool:
			default:
				numeric = false
			}
		}
		if field.Kind != "choices" || numeric && len(field.Options) > 0 {
			s.Request["param_"+field.Key] = "1"
		}
	}
	return s
}

func ValidMeterUnit(m models.PublicModel, fields map[string]models.Field, action, unit string) bool {
	requestOnly := m.AvatarMode != "" || m.Kind == "image" && action != "generation" || action == "voice_clone"
	if requestOnly && unit != "request" {
		return false
	}
	switch unit {
	case "request", "token":
		return true
	case "second":
		return m.Kind == "video" && fields["duration"].Key != ""
	case "kilochars":
		return m.Kind == "audio" && m.AudioMode == "tts"
	}
	return false
}

func ValidChargeMeter(m models.PublicModel, fields map[string]models.Field, action, meter string) bool {
	switch meter {
	case "reference_images":
		return (m.Kind == "image" || m.Kind == "video") && m.MaxImages > 0 &&
			(action == "generation" || action == "video_reference")
	case "reference_seconds", "reference_floor_seconds":
		return m.Kind == "video" && m.MaxVideos > 0 &&
			(action == "video_reference" || meter == "reference_seconds" && action == "generation") &&
			(meter != "reference_floor_seconds" || fields["duration"].Key != "")
	case "characters":
		return m.Kind == "audio" && m.AudioMode == "tts" && action == "generation"
	case "request", "second", "kilochars":
		return ValidMeterUnit(m, fields, action, meter)
	}
	return false
}

func ValidThresholds(meter string, included, minOutputSeconds int64,
	m models.PublicModel, fields map[string]models.Field) bool {
	return included >= 0 && included <= 10000 && (included == 0 || meter == "reference_images") &&
		minOutputSeconds >= 0 && minOutputSeconds <= 10000 &&
		(minOutputSeconds == 0 || m.Kind == "video" && fields["duration"].Key != "")
}

// Same-priority conditions must not match the same request.
func Overlap(left, right map[string]any) bool {
	if len(left) != len(right) {
		return false
	}
	for key, value := range right {
		if other, ok := left[key]; ok && !reflect.DeepEqual(other, value) {
			return false
		}
	}
	return true
}

func ValidScope(m models.PublicModel, fields map[string]models.Field, action string, when map[string]any) bool {
	if !slices.Contains(BillableActions(m), action) || !m.AllowsCombination(when) {
		return false
	}
	if len(when) > 0 && (m.Kind == "image" && action != "generation" || action == "voice_clone") {
		return false
	}
	for k, v := range when {
		f, ok := fields[k]
		if !ok || !ValidField(f, v) {
			return false
		}
	}
	return true
}

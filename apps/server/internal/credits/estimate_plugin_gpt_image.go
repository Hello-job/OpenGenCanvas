package credits

import (
	"encoding/json"
	"maps"
	"strconv"
	"strings"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
)

type gptImage26Plugin struct{}

func (gptImage26Plugin) id() string { return "gpt-image-2.6-tiers" }

func (gptImage26Plugin) supports(kind, upstream string, r *Rule) bool {
	if kind != "image" || !isGPTImage26(upstream) || r == nil || r.Free ||
		(r.Action != "" && r.Action != "generation") {
		return false
	}
	if p := r.Program; p != nil {
		return p.Estimate == "" && p.Plugin == "receipt" && p.Uses("usage_output")
	}
	return r.Settlement == APIMartBilledUSD
}

func isGPTImage26(upstream string) bool {
	return upstream == "gpt-image-2.6-flare" || upstream == "gpt-image-2.6-sunburst"
}

// gptImageTiers affects only the canvas estimate. A zero base uses the selected
// channel's low-quality 1K projection including inputs and customer pricing.
type gptImageTiers struct {
	Base           int `json:"base"`
	MediumStep     int `json:"mediumStep"`
	HighStep       int `json:"highStep"`
	XHighStep      int `json:"xhighStep"`
	MaxStep        int `json:"maxStep"`
	ResolutionStep int `json:"resolutionStep"`
}

// GPT Image 2.6 square 1K output at USD 30/M tokens and 280 credits/USD:
// 824, 1449, 1756, 3122 and 7024 tokens round to 7, 12, 15, 26 and 59 credits.
func defaultImageTiers() *gptImageTiers {
	return &gptImageTiers{MediumStep: 5, HighStep: 3, XHighStep: 11, MaxStep: 33, ResolutionStep: 20}
}

func (gptImage26Plugin) defaults() json.RawMessage {
	data, _ := json.Marshal(defaultImageTiers())
	return data
}

func (gptImage26Plugin) valid(config json.RawMessage) bool {
	return decodeGPTImageTiers(config) != nil
}

func decodeGPTImageTiers(config json.RawMessage) *gptImageTiers {
	var fields map[string]*int
	if json.Unmarshal(config, &fields) != nil || len(fields) != 6 {
		return nil
	}
	for _, key := range []string{"base", "mediumStep", "highStep", "xhighStep", "maxStep", "resolutionStep"} {
		n := fields[key]
		if n == nil || *n < 0 || *n > 1_000_000 || (key != "base" && *n == 0) {
			return nil
		}
	}
	var tiers gptImageTiers
	if json.Unmarshal(config, &tiers) != nil {
		return nil
	}
	return &tiers
}

// OpenAI Images requests carry pixel dimensions. Only an exact catalog preset
// identifies a known ratio and resolution. Automatic and custom sizes keep the hold.
func imageSizePreset(model models.PublicModel, params map[string]any) *models.ImageSizePreset {
	size, _ := params["size"].(string)
	for _, field := range model.Fields {
		if field.Key != "size" {
			continue
		}
		for _, option := range field.Options {
			if option.Value == size {
				return option.ImageSize
			}
		}
	}
	return nil
}

func (gptImage26Plugin) project(
	upstream string, model models.PublicModel, params map[string]any, refs int,
) usageProjection {
	preset := imageSizePreset(model, params)
	if preset == nil {
		return nil
	}
	quality, _ := params["quality"].(string)
	tokens, _ := gptOutputTokens(upstream, preset.Ratio, strings.ToLower(preset.Resolution), quality)
	return gptProjection(tokens, refs)
}

func gptProjection(tokens int64, refs int) usageProjection {
	if tokens <= 0 {
		return nil
	}
	return func(request metering.Facts) metering.Facts {
		return metering.Facts{
			"usage_output":      strconv.FormatInt(tokens, 10),
			"usage_text":        request["characters"],
			"usage_image":       strconv.Itoa(refs * gptReferenceTokens),
			"usage_cached_text": "0", "usage_cached_image": "0",
		}
	}
}

// The canvas tier is a display hint only. Keep the usage projection, bound
// quote and receipt separate. Apply the step after the customer's multiplier.
func (gptImage26Plugin) estimate(
	config json.RawMessage, q quotePrice, in EstimateInput, refs int, actual Estimate,
) string {
	params := in.Input.Parameters
	quality, _ := params["quality"].(string)
	tiers := decodeGPTImageTiers(config)
	if tiers == nil {
		return ""
	}
	var resolution string
	var base Estimate
	switch {
	case q.rule.Program != nil:
		p := q.rule.Program
		if p.Estimate != "" || p.Plugin != "receipt" || !p.Uses("usage_output") {
			return ""
		}
		preset := imageSizePreset(q.media.Model, params)
		if preset == nil {
			return ""
		}
		resolution = strings.ToLower(preset.Resolution)
		if tiers.Base > 0 || resolution == "1k" && quality == "low" {
			return imageTierAmount(tiers, quality, resolution, actual.Amount, actual.Reserve)
		}
		tokens, err := gptOutputTokens(q.media.UpstreamModel, preset.Ratio, "1k", "low")
		if err != nil ||
			expressionEstimate(*q.rule, in.Input, refs, gptProjection(tokens, refs), &base) != nil || !base.Estimated {
			return ""
		}
	case q.rule.Settlement == APIMartBilledUSD:
		resolution, _ = params["resolution"].(string)
		if tiers.Base > 0 || resolution == "1k" && quality == "low" {
			return imageTierAmount(tiers, quality, resolution, actual.Amount, actual.Reserve)
		}
		in.Input.Parameters = maps.Clone(params)
		in.Input.Parameters["resolution"] = "1k"
		in.Input.Parameters["quality"] = "low"
		if err := baseEstimate(q, in, 0, refs, &base); err != nil || !base.Estimated {
			return ""
		}
	default:
		return ""
	}
	value, err := groupedPreview(q.frozen, q.rule, base.Amount, in.Input, refs, nil, nil)
	if err != nil {
		return ""
	}
	return imageTierAmount(tiers, quality, resolution, value, actual.Reserve)
}

func imageTierAmount(t *gptImageTiers, quality, resolution, base, reserve string) string {
	whole := int64(t.Base)
	if whole == 0 {
		n, err := amount(base, false)
		if err != nil || n == 0 {
			return ""
		}
		whole = max(1, (n+Scale/2)/Scale)
	}
	switch quality {
	case "max", "auto":
		whole += int64(t.MaxStep)
		fallthrough
	case "xhigh":
		whole += int64(t.XHighStep)
		fallthrough
	case "high":
		whole += int64(t.HighStep)
		fallthrough
	case "medium":
		whole += int64(t.MediumStep)
	case "low":
	default:
		return ""
	}
	switch resolution {
	case "1k":
	case "2k":
		whole += int64(t.ResolutionStep)
	case "4k":
		whole += 2 * int64(t.ResolutionStep)
	default:
		return ""
	}
	if whole*Scale > MaxAmount {
		return ""
	}
	if reserve != "" {
		limit, err := amount(reserve, false)
		if err != nil || whole*Scale > limit {
			return ""
		}
	}
	return strconv.FormatInt(whole*Scale, 10)
}

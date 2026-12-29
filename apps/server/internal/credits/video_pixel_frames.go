package credits

import (
	"opengencanvas.local/server/internal/models"
	"slices"
	"strings"
)

const SeedancePixelFrames = "seedance_pixel_frames"

const (
	seedanceFPS    = 24
	seedanceMargin = 10
)

var seedanceRatios = []string{"16:9", "4:3", "1:1", "3:4", "9:16", "21:9"}
var seedanceDimensions = map[string][6][2]int64{
	"480p":  {{864, 496}, {752, 560}, {640, 640}, {560, 752}, {496, 864}, {992, 432}},
	"720p":  {{1280, 720}, {1112, 834}, {960, 960}, {834, 1112}, {720, 1280}, {1470, 630}},
	"1080p": {{1920, 1080}, {1664, 1248}, {1440, 1440}, {1248, 1664}, {1080, 1920}, {2206, 946}},
	"2160p": {{3840, 2160}, {3326, 2494}, {2880, 2880}, {2494, 3326}, {2160, 3840}, {4398, 1886}},
}

var seedance10Dimensions = map[string][6][2]int64{
	"480p":  {{864, 480}, {736, 544}, {640, 640}, {544, 736}, {480, 864}, {960, 416}},
	"720p":  {{1248, 704}, {1120, 832}, {960, 960}, {832, 1120}, {704, 1248}, {1504, 640}},
	"1080p": {{1920, 1088}, {1664, 1248}, {1440, 1440}, {1248, 1664}, {1088, 1920}, {2176, 928}},
}

type VideoTokenEstimate struct {
	Width           int64 `json:"width"`
	Height          int64 `json:"height"`
	FramesPerSecond int64 `json:"framesPerSecond"`
	OutputMS        int64 `json:"outputMs"`
	ReferenceMS     int64 `json:"referenceMs"`
	FormulaTokens   int64 `json:"formulaTokens"`
	ReservedTokens  int64 `json:"reservedTokens"`
}

func isSeedanceFormula(r *Rule) bool {
	return r != nil && r.Estimate != nil && r.Estimate.Formula == SeedancePixelFrames
}

func pixelFrameRuleValid(m models.PricingDefinition, r Rule) bool {
	if m.Kind != "video" || r.Unit != "token" || r.Estimate == nil || r.Estimate.Rate != "0" ||
		r.Estimate.Cost != nil || r.Tokens == nil || r.Tokens.Input != "0" || r.Tokens.CachedInput != nil ||
		r.Tokens.Output == "0" || r.Settlement != "" && r.Settlement != SeedancePixelFrames {
		return false
	}
	size := slices.ContainsFunc(m.Fields, func(f models.Field) bool { return f.Key == "resolution" })
	ratio := slices.ContainsFunc(m.Fields, func(f models.Field) bool { return f.Key == "ratio" })
	duration := slices.ContainsFunc(m.Fields, func(f models.Field) bool { return f.Key == "duration" })
	return size && ratio && duration && seedanceFamily(m.UpstreamModel) != ""
}

func seedanceFamily(model string) string {
	name := strings.ReplaceAll(strings.ToLower(model), ".", "-")
	for _, version := range []string{"1-0", "1-5", "2-0", "2-5"} {
		if strings.Contains(name, "seedance-"+version) {
			return version
		}
	}
	return ""
}

func videoPixelEstimate(upstream string, params map[string]any, referenceMS int64) (*VideoTokenEstimate, error) {
	duration, err := requestedSeconds(params["duration"])
	if err != nil || referenceMS < 0 || referenceMS > 10_000_000 {
		return nil, ErrMetered
	}
	resolution, _ := params["resolution"].(string)
	resolution = strings.ToLower(resolution)
	if resolution == "4k" {
		resolution = "2160p"
	}
	ratio, _ := params["ratio"].(string)
	i := slices.Index(seedanceRatios, ratio)
	family := seedanceFamily(upstream)
	table := seedanceDimensions
	if family == "1-0" {
		table = seedance10Dimensions
	}
	sizes, ok := table[resolution]
	if i < 0 || !ok || family == "" {
		return nil, ErrMetered
	}
	w, h := sizes[i][0], sizes[i][1]
	if family == "2-5" && resolution == "480p" {
		switch ratio {
		case "16:9":
			w, h = 854, 480
		case "9:16":
			w, h = 480, 854
		}
	}
	ms := duration * 1000
	tokens := ((ms+referenceMS)*w*h*seedanceFPS + 1_023_999) / 1_024_000
	return &VideoTokenEstimate{Width: w, Height: h, FramesPerSecond: seedanceFPS, OutputMS: ms,
		ReferenceMS: referenceMS, FormulaTokens: tokens, ReservedTokens: (tokens*(100+seedanceMargin) + 99) / 100}, nil
}

func pixelFrameSale(r *Rule, t *VideoTokenEstimate, reserve bool) (int64, error) {
	if t == nil || r.Tokens == nil {
		return 0, ErrMetered
	}
	count := t.FormulaTokens
	if reserve {
		count = t.ReservedTokens
	}
	return tokenSaleAmount(*r.Tokens, r.Sale, outputOnlyUsage(count))
}

func pixelFrameReserve(r *Rule, t *VideoTokenEstimate, maximum int64, cause error) (int64, error) {
	if cause != nil || !isSeedanceFormula(r) {
		return maximum, cause
	}
	reserve, err := pixelFrameSale(r, t, true)
	if err != nil || reserve > maximum {
		return 0, ErrPricing
	}
	return reserve, nil
}

func outputOnlyUsage(output int64) TokenUsage {
	var zero int64
	return TokenUsage{Input: &zero, Output: &output}
}

func pixelFrameUsage(f PriceSnapshot, u TokenUsage) TokenUsage {
	if f.VideoTokens == nil {
		return u
	}
	if u.Output != nil {
		return outputOnlyUsage(*u.Output)
	}
	if f.Settlement == SeedancePixelFrames {
		return outputOnlyUsage(f.VideoTokens.FormulaTokens)
	}
	return u
}

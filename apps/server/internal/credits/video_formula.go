package credits

import (
	"context"
	"errors"
	"math"
	"slices"
	"strconv"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/storage"
)

const (
	videoReferenceAction = "video_reference"
	outputSeconds        = "output_seconds"
	outputWithReference  = "output_and_reference_seconds"
	APIMartBilledTokens  = "apimart_billed_tokens"
)

// VideoEstimateRule prices requested video duration independently of settlement.
type VideoEstimateRule struct {
	Formula string                 `json:"formula"`
	Rate    string                 `json:"rate"`
	Cost    *gateway.SupplierRates `json:"cost,omitempty"`
}

func videoPricingAction(price *Price, action string, hasReference bool) string {
	if hasReference && action == "generation" &&
		slices.ContainsFunc(price.Rules, func(rule Rule) bool { return rule.Action == videoReferenceAction }) {
		return videoReferenceAction
	}
	return action
}

func validateVideoFormulas(m models.PricingDefinition, r Rule) error {
	if r.Settlement == APIMartBilledUSD {
		if !m.AccountPricing || (m.Kind != "chat" && m.Kind != "image") || r.Unit != "token" || r.CostUnit != "" ||
			r.Cost == nil || r.Cost.Currency != "USD" || !gateway.PositiveCost(r.BillMinorPerUSD) ||
			r.Estimate != nil || len(r.Items) != 0 {
			return ErrInvalid
		}
		return nil
	}
	if r.BillMinorPerUSD != "" {
		return ErrInvalid
	}
	if r.Settlement == SeedancePixelFrames || isSeedanceFormula(&r) {
		if !isSeedanceFormula(&r) || !pixelFrameRuleValid(m, r) {
			return ErrInvalid
		}
		return nil
	}
	if r.Settlement != "" && (r.Settlement != APIMartBilledTokens ||
		r.Unit != "token" || m.Kind != "video" || !m.AccountPricing ||
		r.Tokens == nil || r.Tokens.Input != "0" || r.Tokens.CachedInput != nil || r.Tokens.Output == "0") {
		return ErrInvalid
	}
	if r.Estimate == nil {
		return nil
	}
	e := r.Estimate
	value, err := amount(e.Rate, false)
	if m.Kind != "video" || r.Unit != "token" || err != nil || value == 0 ||
		!slices.ContainsFunc(m.Fields, func(f models.Field) bool { return f.Key == "duration" }) ||
		(e.Cost != nil && !e.Cost.Valid("second")) {
		return ErrInvalid
	}
	if e.Formula == outputSeconds || e.Formula == outputWithReference && r.Action == videoReferenceAction {
		return nil
	}
	return ErrInvalid
}

func requestedSeconds(raw any) (int64, error) {
	var value float64
	switch duration := raw.(type) {
	case float64:
		value = duration
	case string:
		var err error
		value, err = strconv.ParseFloat(duration, 64)
		if err != nil {
			return 0, ErrPricing
		}
	}
	if value > 0 && value <= 10000 {
		return int64(math.Ceil(value)), nil
	}
	return 0, ErrPricing
}

func videoEstimateAmount(estimate *VideoEstimateRule, parameters map[string]any, referenceMS int64) (int64, error) {
	seconds, err := requestedSeconds(parameters["duration"])
	if err != nil {
		return 0, ErrMetered
	}
	if estimate.Formula == outputWithReference {
		if referenceMS <= 0 || referenceMS > 10000000 {
			return 0, ErrMetered
		}
		seconds += (referenceMS + 999) / 1000
	}
	rate, err := amount(estimate.Rate, false)
	if err != nil || rate > 0 && seconds > MaxAmount/rate {
		return 0, ErrPricing
	}
	return rate * seconds, nil
}

func estimateVideoSupplier(e VideoEstimateRule, sample QuoteInput, extra *SupplierAmount) *SupplierAmount {
	e.Rate = "1"
	seconds, err := videoEstimateAmount(&e, sample.Parameters, sample.referenceMS)
	if err != nil {
		return nil
	}
	meter := SupplierMeter{Unit: "second", Rates: *e.Cost, Quantity: seconds, Additional: extra}
	return meter.estimate(TokenUsage{})
}

type videoDurationAsset struct {
	DurationMS       int64
	StorageProfileID *string
	StorageKey       string
	ByteSize         int64
}

func (s *Service) referenceVideoDuration(
	tx *gorm.DB, scopeID string, ids []string, requireDuration bool,
) (int64, error) {
	var total int64
	var missing bool
	seen := map[string]bool{}
	for _, id := range ids {
		if !validID(id) || seen[id] {
			return 0, ErrInvalid
		}
		seen[id] = true
		var media videoDurationAsset
		row := tx.Table("video_assets").Where("id = ? AND scope_id = ?", id, scopeID)
		err := row.Select("duration_ms", "storage_profile_id", "storage_key", "byte_size").Take(&media).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return 0, scope.ErrNotFound
		}
		if err != nil {
			return 0, err
		}
		if media.DurationMS == 0 && requireDuration {
			media.DurationMS = s.measureLegacyVideo(tx.Statement.Context, media)
			if media.DurationMS > 0 {
				err := tx.Table("video_assets").Where("id = ? AND scope_id = ? AND duration_ms = 0", id, scopeID).
					UpdateColumn("duration_ms", media.DurationMS).Error
				if err != nil {
					return 0, err
				}
			}
		}
		missing = missing || media.DurationMS == 0
		total += media.DurationMS
	}
	if missing {
		return 0, nil
	}
	return total, nil
}

func (s *Service) measureLegacyVideo(ctx context.Context, media videoDurationAsset) int64 {
	if s.Storage == nil || media.ByteSize > 30*1024*1024 {
		return 0
	}
	read, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	data, err := s.Storage.ReadObject(read, media.StorageProfileID, media.StorageKey)
	if err != nil {
		return 0
	}
	info, err := storage.InspectVideo(data)
	if err != nil {
		return 0
	}
	return info.DurationMS
}

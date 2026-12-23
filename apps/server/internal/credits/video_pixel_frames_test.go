package credits

import "testing"

func TestSeedancePixelFrames(t *testing.T) {
	params := map[string]any{"resolution": "720p", "duration": "5", "ratio": "9:16"}
	estimate, err := videoPixelEstimate("doubao-seedance-1-5-pro", params, 1350)
	if err != nil || estimate.Width != 720 || estimate.Height != 1280 ||
		estimate.FormulaTokens != 137160 || estimate.ReservedTokens != 150876 {
		t.Fatalf("estimate=%+v err=%v", estimate, err)
	}
	rule := Rule{Tokens: &TokenRates{Input: "0", Output: "1000000"},
		Estimate: &VideoEstimateRule{Formula: SeedancePixelFrames, Rate: "0"}}
	n, err := pixelFrameReserve(&rule, estimate, 200000, nil)
	if err != nil || n != 150876 {
		t.Fatalf("hold=%d err=%v", n, err)
	}
	if _, err = pixelFrameReserve(&rule, estimate, 150875, nil); err == nil {
		t.Fatal("hold above the tariff ceiling was accepted")
	}
	frozen := PriceSnapshot{VideoTokens: estimate, Settlement: SeedancePixelFrames}
	if used := pixelFrameUsage(frozen, TokenUsage{}); used.Output == nil || *used.Output != 137160 {
		t.Fatalf("expected frozen formula usage, got %+v", used)
	}
	provider := int64(142000)
	if used := pixelFrameUsage(frozen, TokenUsage{Output: &provider}); used.Output == nil || *used.Output != provider {
		t.Fatalf("expected supplier usage, got %+v", used)
	}
	params["ratio"] = "auto"
	if _, err = videoPixelEstimate("doubao-seedance-1-5-pro", params, 0); err == nil {
		t.Fatal("accepted an unknown output size for formula settlement")
	}
}

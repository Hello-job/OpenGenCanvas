package models

import (
	"fmt"
	"testing"
)

func TestFlareSizePresetLimits(t *testing.T) {
	options := gptImageFlareSizes()
	if len(options) != 46 || options[len(options)-1].Value != "auto" {
		t.Fatalf("want 45 pixel sizes and auto, got %d options", len(options))
	}
	tierRatios := make(map[string]bool, len(options))
	values := make(map[any]bool, len(options))
	for _, option := range options[:len(options)-1] {
		var w, h, x, y int
		size, ok := option.Value.(string)
		if !ok || option.ImageSize == nil {
			t.Fatalf("missing size metadata: %#v", option)
		}
		if _, err := fmt.Sscanf(size, "%dx%d", &w, &h); err != nil {
			t.Fatal(err)
		}
		if _, err := fmt.Sscanf(option.ImageSize.Ratio, "%d:%d", &x, &y); err != nil {
			t.Fatal(err)
		}
		if min(w, h) <= 0 || w%16 != 0 || h%16 != 0 || max(w, h) > 3840 ||
			w*h < 655360 || w*h > 8294400 || max(w, h) > 3*min(w, h) || w*y != h*x {
			t.Errorf("%s does not match ratio %s or the Flare size limits", size, option.ImageSize.Ratio)
		}
		if option.Label != fmt.Sprintf("%s · %s · %d × %d", option.ImageSize.Ratio, option.ImageSize.Resolution, w, h) {
			t.Errorf("incorrect ratio or resolution label %q", option.Label)
		}
		key := option.ImageSize.Resolution + "/" + option.ImageSize.Ratio
		if values[option.Value] || tierRatios[key] {
			t.Errorf("duplicate option %s (%s)", size, key)
		}
		values[option.Value], tierRatios[key] = true, true
	}
}

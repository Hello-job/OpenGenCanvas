package platform

import (
	"net/http"
	"testing"
	"time"
)

func TestRetryDelay(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	for value, want := range map[string]time.Duration{
		"15": 15 * time.Second, "99999999999": time.Hour,
		now.Add(42 * time.Second).Format(http.TimeFormat): 42 * time.Second,
		now.Add(-time.Second).Format(http.TimeFormat):     0, "bad": 0, "-1": 0,
	} {
		if got := retryDelay(value, now); got != want {
			t.Errorf("Retry-After %q: got %s want %s", value, got, want)
		}
	}
}

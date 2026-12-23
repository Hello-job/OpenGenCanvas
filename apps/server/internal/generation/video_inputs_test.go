package generation

import "testing"

func TestSourceVideoDeliveryRequiresPublicHTTPSOrigin(t *testing.T) {
	for _, raw := range []string{"http://example.com", "https://127.0.0.1", "https://localhost", "https://example.com/private", "https://example.com?token=secret", "https://example.com#x", "https://u:p@example.com"} {
		if validInputBase(raw) {
			t.Fatal("unsafe source delivery origin", raw)
		}
	}
	if !validInputBase("https://canvas.example.com") {
		t.Fatal("public source origin rejected")
	}
}

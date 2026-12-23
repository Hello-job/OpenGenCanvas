package newapi

import "testing"

func TestBoundNeedsChannelKey(t *testing.T) {
	deployment, err := New("http://127.0.0.1:9001", "operator-import-only")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = deployment.Bound(deployment.ChatBaseURL(), "", nil); err == nil {
		t.Fatal("missing channel credential reused operator token")
	}
	bound, err := deployment.Bound(deployment.ChatBaseURL(), "selected", nil)
	if err != nil || bound.token != "selected" || deployment.token != "operator-import-only" {
		t.Fatal("cross-channel credential mutation")
	}
}

package connectors

import "testing"

func TestRedirectValidation(t *testing.T) {
	for _, raw := range []string{"https://claude.ai/api/mcp/auth_callback", "http://127.0.0.1:4321/callback", "http://[::1]:4321/callback", "http://localhost:4321/callback"} {
		if !ValidRedirect(raw) {
			t.Errorf("valid redirect rejected: %s", raw)
		}
	}
	for _, raw := range []string{"http://example.com/callback", "javascript:alert(1)", "https://user:password@example.com/callback", "https://example.com/callback#token", "//example.com/callback", "http://localhost.example.com/callback", "file:///tmp/callback", "https:///missing-host"} {
		if ValidRedirect(raw) {
			t.Errorf("unsafe redirect accepted: %s", raw)
		}
	}
}

func TestScopeValidation(t *testing.T) {
	for _, raw := range []string{"", RunScope, ReadScope + " " + RunScope, RunScope + " " + ReadScope} {
		got, e := normalizeScope(raw)
		if e != nil || got != ReadScope+" "+RunScope {
			t.Errorf("run scope not normalized: %s, %v", got, e)
		}
	}
	if got, e := normalizeScope(ReadScope); e != nil || got != ReadScope {
		t.Fatal("read-only scope widened")
	}
	if _, e := normalizeScope("admin:write"); e != ErrInvalid {
		t.Fatal("unknown scope accepted")
	}
}

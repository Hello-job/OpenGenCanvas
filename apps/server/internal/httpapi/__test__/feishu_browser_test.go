package httpapitest

import (
	"net"
	"net/http"
	"os"
	"testing"
	"time"
)

// This fixture only runs in an opt-in Go test with an isolated database.
func TestFeishuBrowserFixture(t *testing.T) {
	addr := os.Getenv("FEISHU_BROWSER_ADDR")
	if addr == "" {
		t.Skip("FEISHU_BROWSER_ADDR required")
	}
	origin := os.Getenv("FEISHU_BROWSER_PUBLIC_URL")
	if origin == "" {
		t.Fatal("FEISHU_BROWSER_PUBLIC_URL required")
	}
	f := newFeishuFixture(t, origin, true)
	// First consent simulates an existing basic grant; the next consent adds discovery scopes.
	f.provider.legacyFirstAuthorization = true
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: f.router, ReadHeaderTimeout: 5 * time.Second}
	defer server.Close()
	go server.Serve(listener)
	t.Log("Feishu browser fixture ready:", origin)
	select {
	case <-time.After(15 * time.Minute):
	}
}

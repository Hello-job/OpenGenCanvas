package httpapitest

import (
	"net"
	"net/http"
	"os"
	"testing"
	"time"
)

// Opt-in test-only server, reached only after the isolated PostgreSQL assertions.
// It serves the production authenticated handlers without any identity bypass.
func servePlatformUIFixture(t *testing.T, handler http.Handler) {
	t.Helper()
	listener, e := net.Listen("tcp", "127.0.0.1:18194")
	if e != nil {
		t.Fatal(e)
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	defer server.Close()
	go server.Serve(listener)
	t.Log("Platform UI fixture ready: 127.0.0.1:18194")
	until := time.Now().Add(25 * time.Minute)
	for time.Now().Before(until) {
		if _, e := os.Stat(os.Getenv("PLATFORM_UI_FIXTURE")); e == nil {
			return
		}
		time.Sleep(time.Second)
	}
}

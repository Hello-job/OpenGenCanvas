package outbound

import (
	"context"
	"net/http"
	"net/netip"
	"testing"
	"time"
)

func TestPublicAddresses(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "10.1.1.1", "172.16.0.1", "192.168.0.1", "169.254.169.254", "100.64.0.1", "::1", "::ffff:127.0.0.1", "fe80::1", "fc00::1", "2001:db8::1", "64:ff9b::7f00:1", "198.18.0.1"} {
		if PublicIP(netip.MustParseAddr(ip)) {
			t.Fatalf("private address %s", ip)
		}
	}
	for _, ip := range []string{"1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"} {
		if !PublicIP(netip.MustParseAddr(ip)) {
			t.Fatalf("public address %s", ip)
		}
	}
	for _, raw := range []string{"https://user:password@api.example.com/v1", "https://localhost/v1", "https://api.example.com:8443/v1", "http://api.example.com/v1", "https://api.example.com/v1#secret", "https://192.168.1.1/v1"} {
		if _, e := ValidateURL(raw); e == nil {
			t.Fatal(raw)
		}
	}
	if _, e := ValidateURL("https://api.apimart.ai/v1"); e != nil {
		t.Fatal(e)
	}
}
func TestDNSResolutionCannotReachLoopback(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// localhost.localdomain passes syntax validation but resolves to loopback on standard systems.
	req, _ := http.NewRequestWithContext(ctx, "GET", "https://localhost.localdomain/", nil)
	if res, e := NewClient().Do(req); e == nil {
		res.Body.Close()
		t.Fatal("loopback DNS reached a server")
	}
}

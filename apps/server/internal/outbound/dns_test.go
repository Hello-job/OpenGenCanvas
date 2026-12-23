package outbound

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/netip"
	"strings"
	"testing"
)

type dnsTransport func(*http.Request) (*http.Response, error)

func (f dnsTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestDNSURLIsExplicitAndCannotBootstrapThroughSystemDNS(t *testing.T) {
	for _, raw := range []string{"https://cloudflare-dns.com/dns-query", "http://1.1.1.1/dns-query", "https://127.0.0.1/dns-query", "https://198.18.0.1/dns-query", "https://1.1.1.1:8443/dns-query", "https://user:secret@1.1.1.1/dns-query", "https://1.1.1.1/dns-query?token=secret", "https://1.1.1.1"} {
		if _, e := NewClientWithDNS(raw); e == nil {
			t.Fatal("unsafe resolver accepted", raw)
		}
	}
	for _, raw := range []string{"https://1.1.1.1/dns-query", "https://[2606:4700:4700::1111]/dns-query", ""} {
		if _, e := NewClientWithDNS(raw); e != nil {
			t.Fatal(e)
		}
	}
}

func TestDNSFailureClassification(t *testing.T) {
	for _, tc := range []struct {
		name string
		ips  []string
		err  error
		want error
	}{
		{"fake", []string{"198.18.0.236"}, nil, ErrFakeIP},
		{"mixed", []string{"1.1.1.1", "127.0.0.1"}, nil, ErrBlocked},
		{"private", []string{"10.0.0.1"}, nil, ErrBlocked},
		{"empty", nil, nil, ErrDNS},
		{"failed", nil, errors.New("private resolver detail"), ErrDNS},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := newClient(func(context.Context, string) ([]netip.Addr, error) {
				var ips []netip.Addr
				for _, ip := range tc.ips {
					ips = append(ips, netip.MustParseAddr(ip))
				}
				return ips, tc.err
			})
			_, e := c.Get("https://api.example.com/v1/balance")
			if !errors.Is(e, tc.want) {
				t.Fatalf("wrong classification %v", e)
			}
		})
	}
}

func TestHTTPSDNSAnswersRemainSubjectToAddressRules(t *testing.T) {
	for _, tc := range []struct {
		name, body string
		status     int
		want       error
	}{
		{"public", `{"Status":0,"Answer":[{"type":5,"data":"cdn.example.com"},{"type":1,"data":"104.26.10.94"}]}`, 200, nil},
		{"fake", `{"Status":0,"Answer":[{"type":1,"data":"198.18.0.236"}]}`, 200, ErrFakeIP},
		{"mixed", `{"Status":0,"Answer":[{"type":1,"data":"104.26.10.94"},{"type":1,"data":"127.0.0.1"}]}`, 200, ErrBlocked},
		{"private", `{"Status":0,"Answer":[{"type":28,"data":"fd00::1"}]}`, 200, ErrBlocked},
		{"missing", `{"Status":3}`, 200, ErrDNS},
		{"invalid", `{"Status":0,"Answer":[{"type":1,"data":"not-an-ip"}]}`, 200, ErrDNS},
		{"empty", `{"Status":0}`, 200, ErrDNS},
		{"http error", `{"Status":0}`, 503, ErrDNS},
		{"missing status", `{}`, 200, ErrDNS},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := &http.Client{Transport: dnsTransport(func(r *http.Request) (*http.Response, error) {
				if r.URL.Host != "1.1.1.1" || r.URL.Query().Get("name") != "api.example.com" || r.Header.Get("Accept") != "application/dns-json" || r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
					t.Fatal("incorrect DNS request")
				}
				return &http.Response{StatusCode: tc.status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})}
			ips, e := (dohResolver{endpoint: "https://1.1.1.1/dns-query", http: client}).lookup(context.Background(), "api.example.com")
			if tc.want != nil {
				if !errors.Is(e, tc.want) {
					t.Fatal("wrong DNS failure", e)
				}
			} else if e != nil || len(ips) == 0 {
				t.Fatal("public DNS lookup failed", e)
			}
		})
	}
}

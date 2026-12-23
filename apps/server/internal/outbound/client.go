// Package outbound provides the public HTTPS transport shared by providers and media downloads.
package outbound

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

var ErrBlocked = errors.New("outbound_address_blocked")
var ErrDNS = errors.New("outbound_dns_failed")
var ErrFakeIP = errors.New("outbound_fake_ip")

var fakeIPRange = netip.MustParsePrefix("198.18.0.0/15")

var reserved = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"), netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("64:ff9b::/96"),
	netip.MustParsePrefix("64:ff9b:1::/48"), netip.MustParsePrefix("2002::/16"),
}

func PublicIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
		return false
	}
	for _, p := range reserved {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

func ValidateURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Opaque != "" || u.Fragment != "" || strings.ContainsAny(raw, "\r\n\\") || (u.Port() != "" && u.Port() != "443") {
		return nil, ErrBlocked
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if ip, e := netip.ParseAddr(host); e == nil {
		if !PublicIP(ip) {
			return nil, ErrBlocked
		}
		return u, nil
	}
	if host == "localhost" || !strings.Contains(host, ".") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") || strings.HasSuffix(host, ".localhost") {
		return nil, ErrBlocked
	}
	return u, nil
}

type transport struct{ next *http.Transport }

func (t transport) RoundTrip(r *http.Request) (*http.Response, error) {
	if _, e := ValidateURL(r.URL.String()); e != nil {
		return nil, e
	}
	return t.next.RoundTrip(r)
}

// Every new connection resolves and pins a public IP. TLS still verifies the original hostname.
func NewClient() *http.Client {
	return newClient(func(ctx context.Context, host string) ([]netip.Addr, error) {
		return net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	})
}

type lookupFunc func(context.Context, string) ([]netip.Addr, error)

func validateAddresses(ips []netip.Addr) error {
	if len(ips) == 0 {
		return ErrDNS
	}
	for _, ip := range ips {
		if fakeIPRange.Contains(ip.Unmap()) {
			return ErrFakeIP
		}
		if !PublicIP(ip) {
			return ErrBlocked
		}
	}
	return nil
}

func newClient(lookup lookupFunc) *http.Client {
	dialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	base := &http.Transport{
		Proxy: nil, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12},
		TLSHandshakeTimeout: 10 * time.Second, ResponseHeaderTimeout: 30 * time.Second,
		MaxIdleConns: 16, MaxIdleConnsPerHost: 4, IdleConnTimeout: 60 * time.Second,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			host, port, e := net.SplitHostPort(address)
			if e != nil || port != "443" {
				return nil, ErrBlocked
			}
			var ips []netip.Addr
			if ip, err := netip.ParseAddr(host); err == nil {
				ips = []netip.Addr{ip}
			} else {
				ips, e = lookup(ctx, host)
			}
			if e != nil {
				if errors.Is(e, ErrBlocked) || errors.Is(e, ErrFakeIP) {
					return nil, e
				}
				return nil, ErrDNS
			}
			// A mixed private/public DNS answer is rejected rather than selecting a convenient IP.
			if e = validateAddresses(ips); e != nil {
				return nil, e
			}
			for _, ip := range ips {
				conn, e := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
				if e == nil {
					return conn, nil
				}
			}
			return nil, errors.New("outbound_connection_failed")
		},
	}
	return &http.Client{Transport: transport{base}, Timeout: 11 * time.Minute,
		// Credentials and signed output URLs never follow redirects to another endpoint.
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
	}
}

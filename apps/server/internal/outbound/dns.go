package outbound

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

// ValidateDNSURL requires a public IP literal: resolving the resolver must not depend on broken system DNS.
func ValidateDNSURL(raw string) error {
	u, e := ValidateURL(raw)
	if e != nil {
		return errors.New("invalid_outbound_dns_url")
	}
	ip, e := netip.ParseAddr(u.Hostname())
	if e != nil || !PublicIP(ip) || u.RawQuery != "" || u.ForceQuery || u.Path == "" {
		return errors.New("invalid_outbound_dns_url")
	}
	return nil
}

// NewClientWithDNS enables an operator-selected JSON DoH resolver. Empty uses system DNS.
// Resolving to public IPs never disables address checks, TLS verification or redirect protection.
func NewClientWithDNS(raw string) (*http.Client, error) {
	if raw == "" {
		return NewClient(), nil
	}
	if e := ValidateDNSURL(raw); e != nil {
		return nil, e
	}
	resolverClient := NewClient()
	resolverClient.Timeout = dohLookupTimeout
	resolver := dohResolver{endpoint: raw, http: resolverClient}
	return newClient(resolver.lookup), nil
}

// Share one bounded lookup window across both address families and respect earlier request deadlines.
const dohLookupTimeout = 10 * time.Second

type dohResolver struct {
	endpoint string
	http     *http.Client
}

func (d dohResolver) lookup(ctx context.Context, host string) ([]netip.Addr, error) {
	// A finite lookup budget covers both families, not a separate timeout for each record.
	ctx, cancel := context.WithTimeout(ctx, dohLookupTimeout)
	defer cancel()
	var ips []netip.Addr
	for _, kind := range []string{"A", "AAAA"} {
		u, _ := url.Parse(d.endpoint)
		q := u.Query()
		q.Set("name", strings.TrimSuffix(host, "."))
		q.Set("type", kind)
		u.RawQuery = q.Encode()
		req, e := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
		if e != nil {
			return nil, ErrDNS
		}
		req.Header.Set("Accept", "application/dns-json")
		// This client is separate from provider requests and never receives credentials or custom headers.
		res, e := d.http.Do(req)
		if e != nil {
			return nil, ErrDNS
		}
		body, readErr := io.ReadAll(io.LimitReader(res.Body, 64*1024+1))
		res.Body.Close()
		var reply struct {
			Status *int `json:"Status"`
			Answer []struct {
				Type int    `json:"type"`
				Data string `json:"data"`
			} `json:"Answer"`
		}
		if readErr != nil || len(body) > 64*1024 || res.StatusCode != 200 || json.Unmarshal(body, &reply) != nil || reply.Status == nil || *reply.Status != 0 {
			return nil, ErrDNS
		}
		for _, answer := range reply.Answer {
			if answer.Type != 1 && answer.Type != 28 {
				continue
			}
			ip, e := netip.ParseAddr(answer.Data)
			if e != nil {
				return nil, ErrDNS
			}
			ips = append(ips, ip)
		}
	}
	if e := validateAddresses(ips); e != nil {
		return nil, e
	}
	return ips, nil
}

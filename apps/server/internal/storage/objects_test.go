package storage

import (
	"bytes"
	"context"
	"fmt"
	"hash/crc64"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
)

type objectTransport func(*http.Request) (*http.Response, error)

func (f objectTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func SetTestObjectTransport(store *Store, transport func(*http.Request) (*http.Response, error)) {
	store.client = &http.Client{Transport: objectTransport(transport)}
}

func TestNativeOSSAndCOSClients(t *testing.T) {
	for _, provider := range []string{"oss", "cos"} {
		t.Run(provider, func(t *testing.T) {
			store, e := NewLocal(t.TempDir())
			if e != nil {
				t.Fatal(e)
			}
			cfg := Config{Provider: provider, Region: "cn-hangzhou",
				Bucket: "fixture-bucket", PathPrefix: "opengencanvas",
				TransferTimeoutSeconds: 10,
				AccessKeyID:            "test-access-id", AccessKeySecret: "test-secret-value"}
			if provider == "cos" {
				cfg.Region = "ap-guangzhou"
				cfg.Bucket = "fixture-123456789"
			}
			if e = validateConfig(cfg); e != nil {
				t.Fatal(e)
			}
			objects := map[string][]byte{}
			var mu sync.Mutex
			calls := 0
			store.client = &http.Client{Transport: objectTransport(func(req *http.Request) (*http.Response, error) {
				mu.Lock()
				defer mu.Unlock()
				calls++
				if req.URL.Scheme != "https" || "https://"+req.URL.Host != objectEndpoint(cfg) {
					t.Errorf("wrong provider endpoint")
				}
				if req.URL.RawQuery != "" {
					t.Errorf("credentials in URL")
				}
				auth := req.Header.Get("Authorization")
				if auth == "" || strings.Contains(auth, cfg.AccessKeySecret) {
					t.Errorf("missing or plaintext authentication")
				}
				if provider == "oss" && !strings.HasPrefix(auth, "OSS4-HMAC-SHA256 ") {
					t.Errorf("OSS v4 signer missing: %s", auth)
				}
				if provider == "cos" && !strings.Contains(auth, "q-sign-algorithm=sha1") {
					t.Errorf("COS signer missing")
				}
				if req.Header.Get("Cookie") != "" {
					t.Errorf("cookie forwarded")
				}
				status := 200
				headers := make(http.Header)
				data := []byte{}
				switch req.Method {
				case "PUT":
					data, e = io.ReadAll(req.Body)
					if e != nil {
						return nil, e
					}
					objects[req.URL.Path] = bytes.Clone(data)
					headers.Set("x-cos-hash-crc64ecma", fmt.Sprint(crc64.Checksum(data, crc64.MakeTable(crc64.ECMA))))
					data = nil
				case "GET":
					data = objects[req.URL.Path]
					if req.Header.Get("Range") == "bytes=1-3" {
						status = 206
						headers.Set("Content-Range", fmt.Sprintf("bytes 1-3/%d", len(data)))
						data = data[1:4]
					}
				case "DELETE":
					delete(objects, req.URL.Path)
					status = 204
				default:
					t.Errorf("unexpected method %s", req.Method)
				}
				headers.Set("Content-Length", fmt.Sprint(len(data)))
				return &http.Response{StatusCode: status, Header: headers, Body: io.NopCloser(bytes.NewReader(data)), ContentLength: int64(len(data)), Request: req}, nil
			})}
			ctx := context.Background()
			data := []byte("storage fixture")
			if e = store.putCloud(ctx, cfg, "opengencanvas/test", "text/plain", data); e != nil {
				t.Fatal(e)
			}
			out, e := store.getCloud(ctx, cfg, "opengencanvas/test", "", "")
			if e != nil {
				t.Fatal(e)
			}
			got, _ := io.ReadAll(out.Body)
			out.Body.Close()
			if !bytes.Equal(got, data) {
				t.Fatal("object content changed")
			}
			out, e = store.getCloud(ctx, cfg, "opengencanvas/test", "bytes=1-3", "")
			if e != nil {
				t.Fatal(e)
			}
			got, _ = io.ReadAll(out.Body)
			out.Body.Close()
			if string(got) != "tor" || out.StatusCode != 206 {
				t.Fatal("range delivery failed")
			}
			if e = store.deleteCloud(ctx, cfg, "opengencanvas/test"); e != nil {
				t.Fatal(e)
			}
			if calls != 4 || len(objects) != 0 {
				t.Fatal("unexpected calls or cleanup failure", calls)
			}
		})
	}
}

func TestCloudConfigRejectsUnsupportedProvidersAndUnsafeNames(t *testing.T) {
	base := Config{Provider: "oss", Region: "cn-hangzhou",
		Bucket: "test-bucket", PathPrefix: "opengencanvas",
		TransferTimeoutSeconds: 120,
		AccessKeyID:            "id", AccessKeySecret: "secret"}
	for _, change := range []func(*Config){
		func(c *Config) { c.Provider = "s3" }, func(c *Config) { c.Provider = "cos" },
		func(c *Config) { c.Region = "cn-hangzhou.attacker.test" }, func(c *Config) { c.Bucket = "localhost:8080" },
		func(c *Config) { c.PathPrefix = "../escape" }, func(c *Config) { c.AccessKeySecret = "secret\nheader" },
		func(c *Config) { c.TransferTimeoutSeconds = 0 },
	} {
		c := base
		change(&c)
		if validateConfig(c) == nil {
			t.Fatal("invalid storage configuration accepted")
		}
	}
}

package storage_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"hash/crc64"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
)

func TestCloudProfilesIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, e := url.Parse(dsn)
	if e != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated test DB required")
	}
	ctx := context.Background()
	db, e := database.Open(ctx, dsn)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	reset := func() {
		db.ORM.Model(&platform.Setting{}).Where("key = ?", "storage").Updates(map[string]any{"value": "{}", "version": 1, "updated_by": nil})
	}
	reset()
	defer reset()
	actor := "cloud-profile-test-admin"
	if e = db.ORM.Create(&auth.User{ID: actor, Email: "cloud-profiles@example.test", Role: "admin", PasswordHash: "unused"}).Error; e != nil {
		t.Fatal(e)
	}
	defer func() {
		reset()
		db.ORM.Where("actor_id = ?", actor).Delete(&platform.Audit{})
		db.ORM.Where("id = ?", actor).Delete(&auth.User{})
	}()
	crypto, _ := models.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{13}, 32)))
	root := t.TempDir()
	store, e := storage.New(db.ORM, crypto, root, "")
	if e != nil {
		t.Fatal(e)
	}
	var mu sync.Mutex
	objects := map[string][]byte{}
	requests := 0
	failing := false
	previewRequested := false
	transport := func(req *http.Request) (*http.Response, error) {
		mu.Lock()
		defer mu.Unlock()
		requests++
		if req.URL.Scheme != "https" || req.Header.Get("Authorization") == "" {
			t.Error("unsafe storage dispatch")
		}
		if req.URL.RawQuery != "" {
			if req.Method != "GET" || !strings.HasPrefix(req.Header.Get("Authorization"), "OSS4-HMAC-SHA256 ") ||
				len(req.URL.Query()) != 1 ||
				req.URL.Query().Get("x-oss-process") != "image/resize,l_400/format,webp" {
				t.Fatal("unexpected cloud preview query or signer")
			}
			previewRequested = true
			return &http.Response{
				StatusCode:    200,
				Header:        http.Header{"Content-Type": {"image/webp"}},
				Body:          io.NopCloser(strings.NewReader("preview")),
				ContentLength: 7,
				Request:       req,
			}, nil
		}
		status := 200
		headers := make(http.Header)
		data := []byte{}
		key := req.URL.Host + req.URL.Path
		if failing {
			status = 403
			data = []byte(`<Error><Code>AccessDenied</Code><Message>private-cloud-diagnostic</Message></Error>`)
		} else {
			switch req.Method {
			case "PUT":
				data, _ = io.ReadAll(req.Body)
				objects[key] = bytes.Clone(data)
				headers.Set("x-cos-hash-crc64ecma", fmt.Sprint(crc64.Checksum(data, crc64.MakeTable(crc64.ECMA))))
				data = nil
			case "GET":
				data = objects[key]
				if req.Header.Get("Range") == "bytes=1-3" {
					status = 206
					headers.Set("Content-Range", fmt.Sprintf("bytes 1-3/%d", len(data)))
					data = data[1:4]
				}
			case "DELETE":
				delete(objects, key)
				status = 204
			}
		}
		headers.Set("Content-Length", fmt.Sprint(len(data)))
		return &http.Response{StatusCode: status, Header: headers, Body: io.NopCloser(bytes.NewReader(data)), ContentLength: int64(len(data)), Request: req}, nil
	}
	storage.SetTestObjectTransport(store, transport)
	var pic bytes.Buffer
	png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 8, 8)))
	var oldProfile *string
	var oldObject storage.Object
	for _, provider := range []string{"oss", "cos"} {
		before, e := store.Get(ctx)
		if e != nil {
			t.Fatal(e)
		}
		cfg := storage.Config{
			Provider: provider, Region: "cn-hangzhou", Bucket: "fixture-bucket", PathPrefix: "old-prefix",
			TransferTimeoutSeconds: 10, AccessKeyID: "profile-test-id", AccessKeySecret: "profile-test-secret",
		}
		if provider == "cos" {
			cfg.Region = "ap-guangzhou"
			cfg.Bucket = "fixture-123456789"
		}
		saved, e := store.Update(ctx, actor, storage.UpdateInput{Version: before.Version, Config: cfg})
		if e != nil {
			t.Fatal(e)
		}
		if requests != 0 && provider == "oss" {
			t.Fatal("save performed upstream I/O")
		}
		profile, e := store.ActiveProfile(db.ORM.WithContext(ctx))
		if e != nil || profile == nil {
			t.Fatal("active profile unavailable", e)
		}
		object, e := store.PutObject(ctx, profile, "fa100000-0000-4000-8000-000000000001", pic.Bytes(), false)
		if e != nil {
			t.Fatal(e)
		}
		got, e := store.ReadObject(ctx, profile, object.Key)
		if e != nil || !bytes.Equal(got, pic.Bytes()) {
			t.Fatal("cloud archive unreadable", e)
		}
		response, e := store.OpenObject(ctx, profile, object.Key, "bytes=1-3")
		if e != nil {
			t.Fatal(e)
		}
		ranged, _ := io.ReadAll(response.Body)
		response.Body.Close()
		if response.StatusCode != 206 || !bytes.Equal(ranged, pic.Bytes()[1:4]) {
			t.Fatal("cloud range failed")
		}
		result, e := store.Test(ctx, actor, saved.Version)
		if e != nil || !result.LastTestOK {
			t.Fatal("read/write/delete test failed", e)
		}
		if len(objects) != map[bool]int{true: 1, false: 2}[provider == "oss"] {
			t.Fatal("test object not removed", len(objects))
		}
		if oldProfile != nil {
			got, e = store.ReadObject(ctx, oldProfile, oldObject.Key)
			if e != nil || !bytes.Equal(got, pic.Bytes()) {
				t.Fatal("store switch broke historical OSS object", e)
			}
			out, err := store.OpenOSSPreview(ctx, oldProfile, oldObject.Key, 400)
			if err != nil {
				t.Fatal(err)
			}
			data, err := io.ReadAll(out.Body)
			out.Body.Close()
			if err != nil || !previewRequested || out.Header.Get("Content-Type") != "image/webp" ||
				string(data) != "preview" {
				t.Fatal("historical OSS preview was not processed")
			}

		}
		oldProfile, oldObject = profile, object
	}
	current, _ := store.Get(ctx)
	failing = true
	tested, e := store.Test(ctx, actor, current.Version)
	if e != nil || tested.LastTestOK || tested.LastTestError != "storage_test_failed" {
		t.Fatal("cloud failure not reported safely", e)
	}
	// A new store process can decrypt the persisted profile and read the old object
	// after the active configuration has switched back to local storage.
	failing = false
	if _, e = store.Update(ctx, actor, storage.UpdateInput{
		Version: current.Version, Config: storage.Config{Provider: "local"},
	}); e != nil {
		t.Fatal(e)
	}
	restored, e := storage.New(db.ORM, crypto, root, "")
	if e != nil {
		t.Fatal(e)
	}
	storage.SetTestObjectTransport(restored, transport)
	got, e := restored.ReadObject(ctx, oldProfile, oldObject.Key)
	if e != nil || !bytes.Equal(got, pic.Bytes()) {
		t.Fatal("cloud profile not durable after restart", e)
	}
}

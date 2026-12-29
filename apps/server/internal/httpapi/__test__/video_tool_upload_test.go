package httpapitest

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"opengencanvas.local/server/internal/assets"
)

func checkVideoToolUpload(t *testing.T, router http.Handler, origin string, tokens map[string]string) {
	t.Helper()
	clip, err := os.ReadFile("../../storage/testdata/reference-five-seconds.mp4")
	mustProvider(t, err)
	const scopeID = "personal:video-tool-test-user"
	requestID := "bdba327a-f5fd-4154-8a01-c2fb20f89adc"
	upload := func(actor string, data []byte, want int) assets.Asset {
		t.Helper()
		var buf bytes.Buffer
		form := multipart.NewWriter(&buf)
		metadata, err := json.Marshal(map[string]string{"scopeId": scopeID, "requestId": requestID})
		mustProvider(t, err)
		mustProvider(t, form.WriteField("input", string(metadata)))
		file, err := form.CreateFormFile("file", "reference.mp4")
		mustProvider(t, err)
		_, err = file.Write(data)
		mustProvider(t, err)
		mustProvider(t, form.Close())
		req := httptest.NewRequest("POST", "/api/v1/tools/video-generator/references", &buf)
		req.Header.Set("Origin", origin)
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.Header.Set("X-OpenGenCanvas-Request", "1")
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[actor]})
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("video upload got %d want %d: %s", out.Code, want, out.Body.String())
		}
		var asset assets.Asset
		if want == 201 {
			mustProvider(t, json.Unmarshal(out.Body.Bytes(), &asset))
		}
		return asset
	}
	asset := upload("user", clip, 201)
	if asset.DurationMS != 5000 || asset.ScopeID != scopeID ||
		asset.ContentType != "video/mp4" || asset.URL != "/api/v1/video-assets/"+asset.ID {
		t.Fatalf("invalid archived video: %+v", asset)
	}
	if upload("user", clip, 201).ID != asset.ID {
		t.Fatal("retry created another asset")
	}
	upload("user", []byte("not an MP4"), 400)
	different, err := os.ReadFile("../../storage/testdata/sample.mp4")
	mustProvider(t, err)
	upload("user", different, 409)
	upload("other", clip, 404)

	// A valid MP4 free-space box brings the file above the default image upload limit.
	large := make([]byte, 30*1024*1024+1)
	padding := large[copy(large, clip):]
	binary.BigEndian.PutUint32(padding, uint32(len(padding)))
	copy(padding[4:], "free")
	requestID = "a00f2647-2ebb-497d-a61a-9fca5be6d8b7"
	largeAsset := upload("user", large, 201)
	if largeAsset.ByteSize != int64(len(large)) || largeAsset.DurationMS != asset.DurationMS {
		t.Fatalf("large tool video did not survive upload: %+v", largeAsset)
	}
}

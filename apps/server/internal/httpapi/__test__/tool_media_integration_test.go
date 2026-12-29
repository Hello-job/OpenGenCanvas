package httpapitest

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strconv"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/toolmedia"
)

func TestToolMediaPresentationIntegration(t *testing.T) {
	db, admin, member, root, router := toolMediaFixture(t)
	const adminBase = "/api/v1/admin/settings/tool-media"
	const publicBase = "/api/v1/tool-media"
	const cover = "cover.image-generate"
	const example = "example.image-generator.portrait"
	request := func(method, path, token string, version int, data []byte, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := toolMediaRequest(t, method, path, token, version, data)
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != status {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, out.Code, status, out.Body)
		}
		return out
	}
	var pngFile bytes.Buffer
	if err := png.Encode(&pngFile, image.NewRGBA(image.Rect(0, 0, 16, 16))); err != nil {
		t.Fatal(err)
	}
	data := pngFile.Bytes()
	request("GET", publicBase, "", 0, nil, 401)
	request("GET", adminBase, member, 0, nil, 403)
	request("POST", adminBase+"/"+cover, member, 1, data, 403)
	request("POST", adminBase+"/"+cover, admin, 1, []byte("not an image"), 400)
	base := readToolMediaResponse(t, request("GET", publicBase, member, 0, nil, 200))
	if base.Version != 1 || len(base.Files) != 0 {
		t.Fatalf("migration did not preserve built-in defaults: %+v", base)
	}
	savedCover := readToolMediaResponse(t, request("POST", adminBase+"/"+cover, admin, 1, data, 200))
	request("POST", adminBase+"/"+example, admin, 1, data, 409)
	savedBoth := readToolMediaResponse(t, request("POST", adminBase+"/"+example, admin, 2, data, 200))
	if savedBoth.Files[cover] != savedCover.Files[cover] || savedBoth.Files[example].ID == savedBoth.Files[cover].ID {
		t.Fatal("saving an example overwrote the cover or reused its identity")
	}
	coverURL := publicBase + "/" + cover + "/" + savedBoth.Files[cover].ID
	exampleURL := publicBase + "/" + example + "/" + savedBoth.Files[example].ID
	asset := request("GET", exampleURL, member, 0, nil, 200)
	if asset.Header().Get("Content-Type") != "image/png" || !bytes.Equal(asset.Body.Bytes(), data) {
		t.Fatal("example bytes not delivered as PNG")
	}
	request("GET", exampleURL, "", 0, nil, 401)
	request("GET", publicBase+"/"+cover+"/"+savedBoth.Files[example].ID, member, 0, nil, 404)
	reset := readToolMediaResponse(t, request("POST", adminBase+"/"+example, admin, 3, nil, 200))
	if reset.Version != 4 || reset.Files[example].ID != "" || reset.Files[cover] != savedBoth.Files[cover] {
		t.Fatal("resetting an example changed an unrelated slot")
	}
	request("GET", exampleURL, member, 0, nil, 404)
	request("GET", coverURL, member, 0, nil, 200)
	const videoSlot = "example.video-generator.product.video"
	video, err := os.ReadFile("../../storage/testdata/sample.mp4")
	if err != nil {
		t.Fatal(err)
	}
	request("POST", adminBase+"/"+videoSlot, admin, 4, data, 400)
	withVideo := readToolMediaResponse(t, request("POST", adminBase+"/"+videoSlot, admin, 4, video, 200))
	videoURL := publicBase + "/" + videoSlot + "/" + withVideo.Files[videoSlot].ID
	req := toolMediaRequest(t, "GET", videoURL, member, 0, nil)
	req.Header.Set("Range", "bytes=0-7")
	partial := httptest.NewRecorder()
	router.ServeHTTP(partial, req)
	if partial.Code != 206 || partial.Header().Get("Content-Type") != "video/mp4" ||
		!bytes.Equal(partial.Body.Bytes(), video[:8]) {
		t.Fatal("video example does not support ranged playback")
	}
	reset = readToolMediaResponse(t, request("POST", adminBase+"/"+videoSlot, admin, 5, nil, 200))
	// Force an audit insert to fail after the new local file is written.
	if err := db.ORM.Create(&platform.Audit{
		SettingKey: "tool_media", Version: 7, ActorID: "tool-media-admin", PublicValue: "{}",
	}).Error; err != nil {
		t.Fatal(err)
	}
	request("POST", adminBase+"/"+cover, admin, 6, data, 500)
	request("GET", coverURL, member, 0, nil, 200)
	reloaded := readToolMediaResponse(t, request("GET", publicBase, member, 0, nil, 200))
	files, err := os.ReadDir(root)
	if err != nil || reloaded.Version != reset.Version ||
		len(files) != 1 || files[0].Name() != savedBoth.Files[cover].ID {
		t.Fatal("failed save left a new setting or orphan file", err)
	}
}

func toolMediaFixture(t *testing.T) (*database.DB, string, string, string, http.Handler) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	const password = "Tool media fixture password 128!"
	hash, err := auth.HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	accounts := auth.New(db.ORM, "http://127.0.0.1:3030", nil)
	login := func(id, role string) string {
		t.Helper()
		user := auth.User{ID: id, Email: id + "@example.test", Role: role, PasswordHash: hash}
		if err := db.ORM.Create(&user).Error; err != nil {
			t.Fatal(err)
		}
		_, token, err := accounts.Login(ctx, user.Email, password)
		if err != nil {
			t.Fatal(err)
		}
		return token
	}
	root := t.TempDir()
	store, err := storage.NewLocal(root)
	if err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	platformapi.Register(router, accounts, &platform.Service{DB: db.ORM}, store)
	return db, login("tool-media-admin", "admin"), login("tool-media-member", "user"), root, router
}

func toolMediaRequest(t *testing.T, method, path, token string, version int, data []byte) *http.Request {
	t.Helper()
	var body bytes.Buffer
	var contentType string
	if method == "POST" {
		form := multipart.NewWriter(&body)
		_ = form.WriteField("version", strconv.Itoa(version))
		if data == nil {
			_ = form.WriteField("reset", "1")
		} else {
			file, err := form.CreateFormFile("file", "fixture.png")
			if err != nil {
				t.Fatal(err)
			}
			_, _ = file.Write(data)
		}
		_ = form.Close()
		contentType = form.FormDataContentType()
	}
	req := httptest.NewRequest(method, path, &body)
	if token != "" {
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
		req.Header.Set("Origin", "http://127.0.0.1:3030")
		req.Header.Set("X-OpenGenCanvas-Request", "1")
	}
	return req
}

func readToolMediaResponse(t *testing.T, response *httptest.ResponseRecorder) toolmedia.Catalog {
	t.Helper()
	var result toolmedia.Catalog
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	return result
}

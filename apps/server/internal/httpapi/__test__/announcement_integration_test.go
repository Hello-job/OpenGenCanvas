package httpapitest

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	platformapi "opengencanvas.local/server/internal/httpapi/platform"
	"opengencanvas.local/server/internal/platform"
)

func TestAnnouncementIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	parsed, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(parsed.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := database.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	const password = "Announcement fixture password 128!"
	hash, err := auth.HashPassword(password)
	if err != nil {
		t.Fatal(err)
	}
	admin := auth.User{
		ID: "announcement-admin", Email: "announcement-admin@example.test", Role: "admin", PasswordHash: hash,
	}
	member := auth.User{
		ID: "announcement-user", Email: "announcement-user@example.test", Role: "user", PasswordHash: hash,
	}
	if err := db.ORM.Create([]auth.User{admin, member}).Error; err != nil {
		t.Fatal(err)
	}
	defer func() {
		db.ORM.Model(&platform.Setting{}).Where("key = ?", "announcement").
			Updates(map[string]any{"value": "{}", "version": 1, "updated_by": nil})
		db.ORM.Where("setting_key = ?", "announcement").Delete(&platform.Audit{})
		db.ORM.Where("id IN ?", []string{admin.ID, member.ID}).Delete(&auth.User{})
	}()
	accounts := auth.New(db.ORM, "http://127.0.0.1:3132", nil)
	_, adminToken, err := accounts.Login(ctx, admin.Email, password)
	if err != nil {
		t.Fatal(err)
	}
	_, memberToken, err := accounts.Login(ctx, member.Email, password)
	if err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	platformapi.Register(router, accounts, &platform.Service{DB: db.ORM}, nil)
	request := func(method, path string, body any, token string, csrf bool, want int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(mustJSON(body)))
		if token != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: token})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, out.Code, want, out.Body)
		}
		return out.Body.Bytes()
	}
	const adminPath = "/api/v1/admin/settings/announcement"
	const publicPath = "/api/v1/announcements/active"
	request(http.MethodGet, adminPath, nil, "", false, 401)
	request(http.MethodGet, adminPath, nil, memberToken, false, 403)
	var setting platform.AnnouncementSetting
	if err := json.Unmarshal(request(http.MethodGet, adminPath, nil, adminToken, false, 200), &setting); err != nil {
		t.Fatal(err)
	}
	if setting.Status != "disabled" || setting.Version != 1 || !setting.Announcement.Dismissible {
		t.Fatalf("unexpected migrated setting: %+v", setting)
	}
	public := func() platform.AnnouncementFeed {
		t.Helper()
		var feed platform.AnnouncementFeed
		if err := json.Unmarshal(request(http.MethodGet, publicPath, nil, "", false, 200), &feed); err != nil {
			t.Fatal(err)
		}
		return feed
	}
	if public().Announcement != nil {
		t.Fatal("homepage published the disabled default")
	}
	now := time.Now().UTC()
	future := now.Add(time.Hour)
	past := now.Add(-time.Hour)
	draft := setting.AnnouncementInput
	draft.Announcement.Message = "Upcoming OpenGenCanvas launch"
	draft.Announcement.Enabled = true
	draft.Announcement.StartsAt = &future
	draft.Announcement.Link = &platform.AnnouncementLink{Label: "View", Href: "/login"}
	request(http.MethodPut, adminPath, draft, memberToken, true, 403)
	request(http.MethodPut, adminPath, draft, adminToken, false, 403)
	draft.Announcement.EndsAt = &past
	request(http.MethodPut, adminPath, draft, adminToken, true, 400)
	draft.Announcement.EndsAt = nil
	for _, href := range []string{"//example.test", "http://example.test", "javascript:void(0)"} {
		draft.Announcement.Link.Href = href
		request(http.MethodPut, adminPath, draft, adminToken, true, 400)
	}
	draft.Announcement.Link.Href = "/login"
	save := func(status string) {
		t.Helper()
		body := request(http.MethodPut, adminPath, draft, adminToken, true, 200)
		if err := json.Unmarshal(body, &setting); err != nil {
			t.Fatal(err)
		}
		if setting.Status != status || setting.Version != draft.Version+1 {
			t.Fatalf("unexpected save response: %s", body)
		}
		draft = setting.AnnouncementInput
	}
	stale := draft
	save("scheduled")
	if public().Announcement != nil {
		t.Fatal("homepage published before the start time")
	}
	draft.Announcement.StartsAt = &past
	draft.Announcement.EndsAt = &future
	draft.Announcement.Style = "gradient"
	save("active")
	first := public().Announcement
	if first == nil || first.Message != draft.Announcement.Message || first.Link == nil ||
		first.Link.Href != "/login" || first.Style != "gradient" || first.ExpiresInMS == nil {
		t.Fatalf("unexpected public announcement: %+v", first)
	}
	request(http.MethodPut, adminPath, stale, adminToken, true, 409)
	draft.Announcement.Message = "Updated OpenGenCanvas launch"
	save("active")
	if next := public().Announcement; next == nil || next.ID == first.ID || next.Message != draft.Announcement.Message {
		t.Fatalf("homepage did not receive a new announcement version: %+v", next)
	}
	draft.Announcement.StartsAt = nil
	draft.Announcement.EndsAt = &past
	save("expired")
	if public().Announcement != nil {
		t.Fatal("homepage retained an expired announcement")
	}
	var audits int64
	if err := db.ORM.Model(&platform.Audit{}).
		Where("setting_key = ? AND actor_id = ?", "announcement", admin.ID).Count(&audits).Error; err != nil {
		t.Fatal(err)
	}
	if audits != draft.Version-1 {
		t.Fatalf("expected one audit per saved version, got %d at version %d", audits, draft.Version)
	}
	// A conflicting audit must roll back the setting write.
	audit := platform.Audit{
		SettingKey: "announcement", Version: draft.Version + 1, ActorID: admin.ID, PublicValue: "{}",
	}
	if err := db.ORM.Create(&audit).Error; err != nil {
		t.Fatal(err)
	}
	draft.Announcement.EndsAt = nil
	request(http.MethodPut, adminPath, draft, adminToken, true, 500)
	if public().Announcement != nil {
		t.Fatal("homepage exposed a setting whose audit transaction failed")
	}
}

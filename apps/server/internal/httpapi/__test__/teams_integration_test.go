package httpapitest

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/httpapi"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/teams"
)

func TestTeamsIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is required")
	}
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") {
		t.Fatal("isolated opengencanvas_auth_test_* database required")
	}
	ctx := context.Background()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(database.Migrate(ctx, db))
	must(database.Migrate(ctx, db))
	accounts := auth.New(db.ORM, "http://127.0.0.1:3042", nil)
	r := httpapi.New(
		func(ctx context.Context) error { return database.Ready(ctx, db) },
		slog.New(slog.NewTextHandler(io.Discard, nil)),
		accounts,
	)
	canvasapi.Register(r, accounts, canvas.New(db.ORM))
	service := &teams.Service{DB: db.ORM}
	const password = "Team integration password 123!"
	hash, err := auth.HashPassword(password)
	must(err)
	tokens := map[string]string{}
	for _, name := range []string{"owner", "admin", "editor", "viewer", "outsider"} {
		role := "user"
		if name == "outsider" {
			role = "admin"
		}
		user := auth.User{ID: "team-test-" + name, Email: "teams-" + name + "@example.test", PasswordHash: hash, Role: role}
		must(db.ORM.Create(&user).Error)
		must(scope.EnsurePersonal(db.ORM, user.ID))
		_, raw, err := accounts.Login(ctx, user.Email, password)
		must(err)
		tokens[name] = raw
	}
	actor := func(name string) string { return "team-test-" + name }
	request := func(method, path, body, name string, csrf bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if name != "" {
			req.AddCookie(&http.Cookie{Name: sessionCookie, Value: tokens[name]})
		}
		if csrf {
			req.Header.Set("Origin", accounts.PublicURL)
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-OpenGenCanvas-Request", "1")
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}
	expect := func(w *httptest.ResponseRecorder, code int) {
		t.Helper()
		if w.Code != code {
			t.Fatalf("got %d want %d body %s", w.Code, code, w.Body.String())
		}
	}
	teamID := "afe94200-1111-4111-8111-000000000042"
	path := "/api/v1/teams/" + teamID
	detail := func(name string) teams.Detail {
		t.Helper()
		w := request("GET", path, "", name, false)
		expect(w, 200)
		var d teams.Detail
		must(json.Unmarshal(w.Body.Bytes(), &d))
		return d
	}
	invite := func(name, role string) string {
		t.Helper()
		d := detail("owner")
		must(service.Invite(ctx, actor("owner"), teamID, d.Team.Version, "teams-"+name+"@example.test", role))
		rows, err := service.Inbox(ctx, actor(name))
		must(err)
		if len(rows) != 1 {
			t.Fatal("missing invitation")
		}
		return rows[0].ID
	}
	t.Run("transport and idempotent creation", func(t *testing.T) {
		expect(request("GET", "/api/v1/scopes", "", "", false), 401)
		expect(request("PUT", path, `{"name":"团队一"}`, "owner", false), 403)
		expect(request("PUT", path, `{"name":"团队一","ownerUserId":"forged"}`, "owner", true), 400)
		expect(request("PUT", path, `{"name":"团队一"}`, "owner", true), 200)
		expect(request("PUT", path, `{"name":"团队一"}`, "owner", true), 200)
		expect(request("PUT", path, `{"name":"占用"}`, "outsider", true), 409)
		expect(request("GET", path, "", "outsider", false), 404)
		expect(request("GET", "/api/v1/teams/not-a-uuid", "", "owner", false), 404)
		var n int64
		must(db.ORM.Table("team_audits").Where("team_id=?", teamID).Count(&n).Error)
		if n != 1 {
			t.Fatal("duplicate creation audit")
		}
		d := detail("owner")
		if d.Scope.Role != "owner" || len(d.Members) != 1 || d.Members[0].Role != "owner" || !d.Scope.ResourcesAvailable {
			t.Fatal("invalid effective owner or team availability")
		}
		expect(request("GET", "/api/v1/scopes/"+scope.PersonalID(actor("owner")), "", "outsider", false), 404)
		expect(request("GET", "/api/v1/scopes/"+scope.TeamID(teamID), "", "outsider", false), 404)
		var list struct{ Scopes []scope.Principal }
		w := request("GET", "/api/v1/scopes", "", "outsider", false)
		expect(w, 200)
		must(json.Unmarshal(w.Body.Bytes(), &list))
		if len(list.Scopes) != 1 || list.Scopes[0].Kind != "personal" {
			t.Fatal("scope enumeration leaked")
		}
	})
	t.Run("target bound invitation acceptance and roles", func(t *testing.T) {
		for _, name := range []string{"admin", "editor", "viewer"} {
			id := invite(name, name)
			expect(request("POST", "/api/v1/team-invitations/"+id+"/respond", `{"accept":true}`, "outsider", true), 404)
			var wg sync.WaitGroup
			errs := make(chan error, 2)
			for range 2 {
				wg.Add(1)
				go func() { defer wg.Done(); errs <- service.Respond(ctx, actor(name), id, true) }()
			}
			wg.Wait()
			close(errs)
			for err := range errs {
				must(err)
			}
			p, err := scope.Resolve(db.ORM, actor(name), scope.TeamID(teamID), scope.Read)
			must(err)
			if p.Role != name || p.MembershipVersion != 1 {
				t.Fatal("role not accepted")
			}
		}
		d := detail("owner")
		if err := service.Invite(ctx, actor("viewer"), teamID, d.Team.Version, "teams-outsider@example.test", "viewer"); !errors.Is(err, scope.ErrForbidden) {
			t.Fatal("viewer invited", err)
		}
		if err := service.Invite(ctx, actor("editor"), teamID, d.Team.Version, "teams-outsider@example.test", "viewer"); !errors.Is(err, scope.ErrForbidden) {
			t.Fatal("editor invited", err)
		}
		if err := service.Invite(ctx, actor("admin"), teamID, d.Team.Version, "teams-outsider@example.test", "admin"); !errors.Is(err, scope.ErrForbidden) {
			t.Fatal("admin escalated invitation", err)
		}
		if err := service.ChangeMember(ctx, actor("admin"), teamID, actor("viewer"), "admin", d.Team.Version, false); !errors.Is(err, scope.ErrForbidden) {
			t.Fatal("admin escalated member", err)
		}
		if err := service.ChangeMember(ctx, actor("owner"), teamID, actor("owner"), "viewer", d.Team.Version, false); !errors.Is(err, scope.ErrForbidden) {
			t.Fatal("owner removed", err)
		}
		if err := service.ChangeMember(ctx, actor("owner"), teamID, actor("owner"), "", d.Team.Version, true); !errors.Is(err, scope.ErrForbidden) {
			t.Fatal("owner left", err)
		}
		if _, err := scope.Resolve(db.ORM, actor("viewer"), scope.TeamID(teamID), scope.Write); !errors.Is(err, scope.ErrForbidden) {
			t.Fatal("viewer wrote", err)
		}
		if _, err := scope.Resolve(db.ORM, actor("editor"), scope.TeamID(teamID), scope.Write); err != nil {
			t.Fatal("editor cannot write team scope", err)
		}
		if len(detail("viewer").Invitations) != 0 {
			t.Fatal("viewer saw pending invites")
		}
	})
	t.Run("CAS rejects stale and concurrent writes", func(t *testing.T) {
		d := detail("owner")
		must(service.Update(ctx, actor("owner"), teamID, d.Team.Version, "更新名称", false))
		expect(request("PATCH", path, `{"name":"旧名称","archived":false,"version":`+jsonNumber(d.Team.Version)+`}`, "owner", true), 409)
		d = detail("owner")
		errs := make(chan error, 2)
		for _, name := range []string{"并发一", "并发二"} {
			go func() { errs <- service.Update(ctx, actor("owner"), teamID, d.Team.Version, name, false) }()
		}
		a, b := <-errs, <-errs
		if (a == nil) == (b == nil) || a != nil && !errors.Is(a, teams.ErrConflict) || b != nil && !errors.Is(b, teams.ErrConflict) {
			t.Fatal("CAS did not fence", a, b)
		}
	})
	t.Run("audit failure rolls membership and version back", func(t *testing.T) {
		d := detail("owner")
		must(db.ORM.Exec("ALTER TABLE team_audits ADD CONSTRAINT team_test_reject_audit CHECK (action <> 'invite') NOT VALID").Error)
		err := service.Invite(ctx, actor("owner"), teamID, d.Team.Version, "teams-outsider@example.test", "viewer")
		must(db.ORM.Exec("ALTER TABLE team_audits DROP CONSTRAINT team_test_reject_audit").Error)
		if err == nil {
			t.Fatal("audit write failure hidden")
		}
		current := detail("owner")
		if current.Team.Version != d.Team.Version || len(current.Invitations) != 0 {
			t.Fatal("partial invitation write")
		}
	})
	t.Run("remove and rejoin retain increasing membership version", func(t *testing.T) {
		d := detail("owner")
		must(service.ChangeMember(ctx, actor("owner"), teamID, actor("editor"), "", d.Team.Version, true))
		expect(request("GET", path, "", "editor", false), 404)
		id := invite("editor", "viewer")
		must(service.Respond(ctx, actor("editor"), id, true))
		p, err := scope.Resolve(db.ORM, actor("editor"), scope.TeamID(teamID), scope.Read)
		must(err)
		if p.Role != "viewer" || p.MembershipVersion != 3 {
			t.Fatal("membership generation reset", p)
		}
		d = detail("owner")
		must(service.ChangeMember(ctx, actor("editor"), teamID, actor("editor"), "", d.Team.Version, true))
		if err := service.Respond(ctx, actor("editor"), id, true); !errors.Is(err, teams.ErrInvitation) {
			t.Fatal("old invite rejoined", err)
		}
	})
	t.Run("scope read fences concurrent member removal", func(t *testing.T) {
		d := detail("owner")
		locked, release, readDone := make(chan struct{}), make(chan struct{}), make(chan error, 1)
		go func() {
			readDone <- db.ORM.Transaction(func(tx *gorm.DB) error {
				_, err := scope.Resolve(tx, actor("viewer"), scope.TeamID(teamID), scope.Read)
				if err != nil {
					return err
				}
				close(locked)
				<-release
				return nil
			})
		}()
		select {
		case <-locked:
		case <-time.After(5 * time.Second):
			t.Fatal("read did not lock")
		}
		writeDone := make(chan error, 1)
		go func() {
			writeDone <- service.ChangeMember(ctx, actor("owner"), teamID, actor("viewer"), "", d.Team.Version, true)
		}()
		select {
		case err := <-writeDone:
			close(release)
			t.Fatal("membership changed during read", err)
		case <-time.After(100 * time.Millisecond):
		}
		close(release)
		must(<-readDone)
		must(<-writeDone)
	})
	t.Run("personal canvases stay private and explicit scopes are checked", func(t *testing.T) {
		canvasID := "afe94200-2222-4222-8222-000000000042"
		_, err := canvas.New(db.ORM).Create(ctx, actor("owner"), canvasID, "个人画布")
		must(err)
		expect(request("GET", "/api/v1/canvases?scopeId="+url.QueryEscape(scope.PersonalID(actor("owner"))), "", "owner", false), 200)
		expect(request("GET", "/api/v1/canvases?scopeId="+url.QueryEscape(scope.PersonalID(actor("owner"))), "", "admin", false), 404)
		expect(request("GET", "/api/v1/canvases?scopeId="+url.QueryEscape(scope.TeamID(teamID)), "", "owner", false), 200)
		expect(request("GET", "/api/v1/canvases?scopeId=", "", "owner", false), 404)
		expect(request("GET", "/api/v1/canvases?scopeId="+url.QueryEscape(scope.PersonalID(actor("owner")))+"&scopeId=other", "", "owner", false), 404)
		expect(request("GET", "/api/v1/canvases/"+canvasID, "", "admin", false), 404)
		w := request("GET", "/api/v1/canvases", "", "owner", false)
		expect(w, 200)
		if !strings.Contains(w.Body.String(), canvasID) {
			t.Fatal("personal canvas lost")
		}
	})
	t.Run("transfer archive restore invitation lifecycle", func(t *testing.T) {
		d := detail("owner")
		must(service.Transfer(ctx, actor("owner"), teamID, actor("admin"), d.Team.Version))
		if detail("admin").Scope.Role != "owner" || detail("owner").Scope.Role != "admin" {
			t.Fatal("ownership not transferred")
		}
		d = detail("admin")
		must(service.Invite(ctx, actor("admin"), teamID, d.Team.Version, "teams-outsider@example.test", "viewer"))
		rows, err := service.Inbox(ctx, actor("outsider"))
		must(err)
		id := rows[0].ID
		d = detail("admin")
		must(service.RevokeInvitation(ctx, actor("admin"), teamID, id, d.Team.Version))
		if err := service.Respond(ctx, actor("outsider"), id, true); !errors.Is(err, teams.ErrInvitation) {
			t.Fatal("revoked invite accepted", err)
		}
		d = detail("admin")
		must(service.Invite(ctx, actor("admin"), teamID, d.Team.Version, "teams-outsider@example.test", "viewer"))
		rows, err = service.Inbox(ctx, actor("outsider"))
		must(err)
		id = rows[0].ID
		must(db.ORM.Model(&teams.Invitation{}).Where("id=?", id).Update("expires_at", time.Now().Add(-time.Hour)).Error)
		if err := service.Respond(ctx, actor("outsider"), id, true); !errors.Is(err, teams.ErrInvitation) {
			t.Fatal("expired invite accepted", err)
		}
		d = detail("admin")
		must(service.Invite(ctx, actor("admin"), teamID, d.Team.Version, "teams-outsider@example.test", "viewer"))
		rows, err = service.Inbox(ctx, actor("outsider"))
		must(err)
		must(service.Respond(ctx, actor("outsider"), rows[0].ID, false))
		d = detail("admin")
		must(service.Update(ctx, actor("admin"), teamID, d.Team.Version, d.Team.Name, true))
		d = detail("admin")
		if d.Scope.Permissions.Write || d.Scope.Permissions.ManageMembers {
			t.Fatal("archived scope writable")
		}
		if err := service.Update(ctx, actor("owner"), teamID, d.Team.Version, d.Team.Name, false); !errors.Is(err, scope.ErrForbidden) {
			t.Fatal("nonowner restored team", err)
		}
		must(service.Update(ctx, actor("admin"), teamID, d.Team.Version, "团队验收", false))
	})
	t.Run("disabled accounts cannot access scopes", func(t *testing.T) {
		must(db.ORM.Model(&auth.User{}).Where("id=?", actor("outsider")).Update("disabled", true).Error)
		expect(request("GET", "/api/v1/scopes", "", "outsider", false), 401)
		if _, err := scope.Resolve(db.ORM, actor("outsider"), scope.PersonalID(actor("outsider")), scope.Read); !errors.Is(err, scope.ErrNotFound) {
			t.Fatal("disabled actor authorized", err)
		}
	})
	if done := os.Getenv("TEAM_UI_DONE"); done != "" {
		listener, err := net.Listen("tcp", "127.0.0.1:18242")
		must(err)
		server := &http.Server{Handler: r, ReadHeaderTimeout: 5 * time.Second}
		defer server.Close()
		go server.Serve(listener)
		t.Log("Team UI fixture ready: 127.0.0.1:18242")
		deadline := time.Now().Add(25 * time.Minute)
		for time.Now().Before(deadline) {
			if _, err := os.Stat(done); err == nil {
				return
			}
			time.Sleep(time.Second)
		}
		t.Fatal("team UI fixture timed out")
	}
}

func jsonNumber(value int64) string { b, _ := json.Marshal(value); return string(b) }

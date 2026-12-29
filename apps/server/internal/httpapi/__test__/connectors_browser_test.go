package httpapitest

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/connectors"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi"
	agentapi "opengencanvas.local/server/internal/httpapi/agent"
	canvasapi "opengencanvas.local/server/internal/httpapi/canvas"
	connectorsapi "opengencanvas.local/server/internal/httpapi/connectors"
	mediaapi "opengencanvas.local/server/internal/httpapi/media"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

// Opt-in fixture for the real Start routes; never enabled in a deployed server.
func TestConnectorAccountBrowserFixture(t *testing.T) {
	addr, publicURL := os.Getenv("CONNECTOR_ACCOUNT_BROWSER_ADDR"), os.Getenv("CONNECTOR_UI_PUBLIC_URL")
	if addr == "" {
		t.Skip("CONNECTOR_ACCOUNT_BROWSER_ADDR required")
	}
	u, e := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if e != nil || !strings.HasPrefix(u.Path, "/opengencanvas_auth_test_") || publicURL == "" {
		t.Fatal("isolated database and public URL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	db, e := database.Open(ctx, u.String())
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e := database.Migrate(ctx, db); e != nil {
		t.Fatal(e)
	}
	hashed, e := auth.HashPassword("Connector browser fixture 123!")
	if e != nil {
		t.Fatal(e)
	}
	user := auth.User{ID: "connector-browser-user", Email: "connector-browser@example.test", PasswordHash: hashed, Role: "user"}
	if e := db.ORM.Create(&user).Error; e != nil {
		t.Fatal(e)
	}
	oauth := &connectors.Service{DB: db, PublicURL: publicURL}
	verifier := strings.Repeat("b", 43)
	hash := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(hash[:])
	var client connectors.Client
	callback := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("state") != "account-browser" || r.URL.Query().Get("iss") != publicURL {
			http.Error(w, "Invalid callback", 400)
			return
		}
		token, e := oauth.Exchange(r.Context(), "authorization_code", r.URL.Query().Get("code"), client.ID, "http://"+r.Host+"/callback", verifier, oauth.Resource(), "")
		if e != nil {
			http.Error(w, "Token exchange failed", 400)
			return
		}
		grant, _, e := oauth.Authenticate(r.Context(), token.AccessToken)
		if e != nil || !grant.AccountAccess {
			http.Error(w, "Account scope not saved", 500)
			return
		}
		http.Redirect(w, r, publicURL+"/connections", http.StatusSeeOther)
	}))
	defer callback.Close()
	client, e = oauth.Register(ctx, "Scope fixture Codex", []string{callback.URL + "/callback"})
	if e != nil {
		t.Fatal(e)
	}
	begin := func() connectors.Authorization {
		a, e := oauth.Begin(ctx, client.ID, client.RedirectURIs[0], "account-browser", challenge, "S256", "agent:read agent:run", oauth.Resource())
		if e != nil {
			t.Fatal(e)
		}
		return a
	}
	legacy := begin()
	if _, e := oauth.Decide(ctx, user.ID, legacy.ID, true, "", false); e != nil {
		t.Fatal(e)
	}
	fresh := begin()
	accounts := auth.New(db.ORM, publicURL, nil)
	modelService, e := storefront.New(db.ORM, base64.StdEncoding.EncodeToString([]byte(strings.Repeat("x", 32))))
	if e != nil {
		t.Fatal(e)
	}
	canvases := canvas.New(db.ORM)
	const canvasID = "c06e0000-0000-4000-8000-000000000190"
	if _, e := canvases.Create(ctx, user.ID, canvasID, "Agent 接入验收"); e != nil {
		t.Fatal(e)
	}
	files, e := storage.NewLocal(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	media := generation.New(db, modelService, &apimart.Client{}, files)
	media.Canvases = canvases
	agents := &agent.Service{DB: db, Models: modelService, Media: media}
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router := httpapi.New(func(context.Context) error { return nil }, logger, accounts)
	registerModelRoutes(router, accounts, modelService)
	agentapi.Register(router, accounts, agents)
	mediaapi.Register(router, accounts, media)
	canvasapi.Register(router, accounts, canvases)
	connectorsapi.Register(router, accounts, agents)
	listener, e := net.Listen("tcp", addr)
	if e != nil {
		t.Fatal(e)
	}
	server := &http.Server{Handler: router, ReadHeaderTimeout: 5 * time.Second}
	defer server.Close()
	go server.Serve(listener)
	t.Log("account browser fixture ready:", publicURL+"/connect/authorize?request="+fresh.ID)
	t.Log("canvas browser fixture:", publicURL+"/canvas/"+canvasID)
	<-ctx.Done()
}

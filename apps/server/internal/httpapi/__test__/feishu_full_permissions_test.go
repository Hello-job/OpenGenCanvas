package httpapitest

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/integrations/feishu"
)

func testFeishuFullPermissions(t *testing.T, f *feishuFixture) {
	t.Helper()
	resetFeishuLimit(t, f)
	root := "/api/v1/integrations/feishu"
	response := f.request("GET", root+"/permissions/catalog", f.cookie, nil)
	feishuRequire(t, response, 200)
	var catalog feishu.PermissionCatalog
	if err := json.Unmarshal(response.Body.Bytes(), &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Entries) < 1400 || catalog.Version == "" {
		t.Fatal("catalog was narrowed to implemented document tools")
	}
	ctx := context.Background()
	current := func() feishu.Status {
		t.Helper()
		status, err := f.service.Status(ctx, "feishu-user", f.cookie)
		if err != nil {
			t.Fatal(err)
		}
		return status
	}
	users := []string{"im:message:readonly", "calendar:calendar.event:read", "contact:user.base:readonly"}
	tenants := []string{"im:message:send_as_bot"}
	put := func(version int64, catalogVersion string, userScopes, tenantScopes []string, code int) {
		t.Helper()
		feishuRequire(t, f.request("PUT", root+"/permissions", f.cookie, map[string]any{
			"version": version, "catalogVersion": catalogVersion,
			"userScopes": userScopes, "tenantScopes": tenantScopes}), code)
	}
	before := current()
	feishuRequire(t, f.request("GET", root+"/permissions/catalog", "", nil), 401)
	feishuRequire(t, f.request("PUT", root+"/permissions", f.cookie, map[string]any{
		"catalogVersion": catalog.Version, "userScopes": users, "tenantScopes": tenants}), 400)
	put(before.Version, "stale-catalog", users, tenants, 409)
	put(before.Version, catalog.Version, []string{"invented:scope"}, tenants, 400)
	put(before.Version, catalog.Version, tenants, []string{}, 400)
	put(before.Version, catalog.Version, []string{}, []string{"im:message.send_as_user"}, 400)
	put(before.Version, catalog.Version, []string{"im:message:readonly", "im:message:readonly"}, tenants, 400)
	put(before.Version, catalog.Version, users, tenants, 200)
	saved := current()
	if !slices.Equal(saved.SelectedTenantScopes, tenants) || len(saved.SelectedUserScopes) != 4 ||
		!slices.Contains(saved.SelectedUserScopes, "offline_access") || len(saved.SelectedCapabilities) != 0 {
		t.Fatal("full platform scope selection was not saved separately by identity")
	}
	put(before.Version, catalog.Version, []string{}, []string{}, 409)
	f.provider.mu.Lock()
	f.provider.expectedScopes = strings.Join(saved.SelectedUserScopes, " ")
	f.provider.authorizedScopes = f.provider.expectedScopes
	f.provider.mu.Unlock()
	appID := "b1111111-1111-4111-8111-111111111111"
	guidedView(t, f.request("POST", root+"/setup", f.cookie, setupInput(appID, "application")))
	if view := f.pollGuided(t, appID); view.State != "complete" || !view.UserAuthorizationRequired {
		t.Fatal("user permission selection was not carried through application creation")
	}
	authID := "b2222222-2222-4222-8222-222222222222"
	guidedView(t, f.request("POST", root+"/setup", f.cookie, setupInput(authID, "authorization")))
	if view := f.pollGuided(t, authID); view.State != "complete" {
		t.Fatal("message/calendar/contact-only consent still required document scopes")
	}
	connected := current()
	if connected.State != "connected" || len(connected.MissingScopes) != 0 || len(connected.Capabilities) != 0 {
		t.Fatal("non-document authorization failed or invented unrelated tools")
	}
	for _, scope := range users {
		if !slices.Contains(connected.GrantedUserScopes, scope) {
			t.Fatal("actual granted scope missing", scope)
		}
	}
	// Selecting application permissions alone never sends them to user OAuth.
	put(connected.Version, catalog.Version, []string{}, tenants, 200)
	if status := current(); status.State != "application_ready" || len(status.MissingScopes) != 0 {
		t.Fatal("application permissions were claimed as a user grant")
	}
	feishuRequire(t, f.request("POST", root+"/setup", f.cookie,
		setupInput("b3333333-3333-4333-8333-333333333333", "authorization")), 400)
	if err := f.service.Disconnect(ctx, "feishu-user"); err != nil {
		t.Fatal(err)
	}
	appOnly := "b4444444-4444-4444-8444-444444444444"
	guidedView(t, f.request("POST", root+"/setup", f.cookie, setupInput(appOnly, "application")))
	if view := f.pollGuided(t, appOnly); view.State != "complete" || view.UserAuthorizationRequired {
		t.Fatal("application-only setup incorrectly requires user consent")
	}
	if err := f.service.Disconnect(ctx, "feishu-user"); err != nil {
		t.Fatal(err)
	}
	resetFeishuLimit(t, f)
}

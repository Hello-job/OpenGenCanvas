package httpapitest

import (
	"encoding/json"
	"testing"

	"opengencanvas.local/server/internal/plugins"
)

func testPluginManagement(t *testing.T, f *feishuFixture) {
	t.Helper()
	root := "/api/v1/plugins/feishu"
	feishuRequire(t, f.request("GET", "/api/v1/plugins", "", nil), 401)
	feishuRequire(t, f.request("GET", "/api/v1/plugins/unknown", f.cookie, nil), 404)
	get := func(cookie string) plugins.View {
		t.Helper()
		response := f.request("GET", root, cookie, nil)
		feishuRequire(t, response, 200)
		var view plugins.View
		if err := json.Unmarshal(response.Body.Bytes(), &view); err != nil {
			t.Fatal(err)
		}
		return view
	}
	view := get(f.cookie)
	if view.Installation.Installed || len(view.AvailableTools) != 0 {
		t.Fatal("new account automatically installed plugin")
	}
	input := map[string]any{"version": 0, "enabled": false,
		"tools": []string{"feishu_connection", "feishu_read_document"}}
	f.provider.mu.Lock()
	calls := f.provider.calls
	f.provider.mu.Unlock()
	feishuRequire(t, f.request("PUT", root, f.cookie, input), 200)
	feishuRequire(t, f.request("PUT", root, f.cookie, input), 409)
	f.provider.mu.Lock()
	if calls != f.provider.calls {
		t.Fatal("saving installation called provider")
	}
	f.provider.failRefresh = false
	f.provider.mu.Unlock()
	if get(f.other).Installation.Installed {
		t.Fatal("installation leaked to another user")
	}
	feishuRequire(t, f.request("DELETE", root, f.other, map[string]any{"version": 1}), 409)
	input["version"], input["tools"] = 1, []string{"feishu_send_message"}
	feishuRequire(t, f.request("PUT", root, f.cookie, input), 400)
	input["tools"] = []string{"feishu_connection", "feishu_read_document"}
	input["enabled"] = true
	feishuRequire(t, f.request("PUT", root, f.cookie, input), 200)
	f.complete(t, f.begin(t))
	view = get(f.cookie)
	if len(view.AvailableTools) != 2 || view.Connection.State != "connected" {
		t.Fatalf("effective tools missing: %+v", view)
	}
	feishuRequire(t, f.request("POST", root+"/test", f.cookie, nil), 200)
	feishuRequire(t, f.request("POST", root+"/test", f.other, nil), 403)
	admin := map[string]any{"version": view.Setting.Version, "enabled": false}
	feishuRequire(t, f.request("PUT", "/api/v1/admin/plugins/feishu", f.cookie, admin), 403)
	if err := f.db.ORM.Table("users").Where("id=?", "feishu-user").Update("role", "admin").Error; err != nil {
		t.Fatal(err)
	}
	feishuRequire(t, f.request("PUT", "/api/v1/admin/plugins/feishu", f.cookie, admin), 200)
	feishuRequire(t, f.request("PUT", "/api/v1/admin/plugins/feishu", f.cookie, admin), 409)
	if len(get(f.cookie).AvailableTools) != 0 {
		t.Fatal("platform disable not effective")
	}
	admin["version"], admin["enabled"] = view.Setting.Version+1, true
	feishuRequire(t, f.request("PUT", "/api/v1/admin/plugins/feishu", f.cookie, admin), 200)
	if err := f.db.ORM.Table("users").Where("id=?", "feishu-user").Update("role", "user").Error; err != nil {
		t.Fatal(err)
	}
	// A database write failure must not masquerade as a successful installation save.
	if err := f.db.ORM.Exec(`CREATE FUNCTION reject_plugin_save() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'fixture'; END $$;
 CREATE TRIGGER reject_plugin_save BEFORE UPDATE ON plugin_installations
 FOR EACH ROW EXECUTE FUNCTION reject_plugin_save()`).Error; err != nil {
		t.Fatal(err)
	}
	input["version"], input["enabled"] = 2, false
	feishuRequire(t, f.request("PUT", root, f.cookie, input), 500)
	if get(f.cookie).Installation.Version != 2 || !get(f.cookie).Installation.Enabled {
		t.Fatal("failed save mutated installation")
	}
	if err := f.db.ORM.Exec("DROP TRIGGER reject_plugin_save ON plugin_installations; " +
		"DROP FUNCTION reject_plugin_save()").Error; err != nil {
		t.Fatal(err)
	}
	feishuRequire(t, f.request("DELETE", root, f.cookie, map[string]any{"version": 2}), 204)
	view = get(f.cookie)
	if view.Installation.Installed || view.Installation.Enabled || view.Connection.State != "connected" {
		t.Fatal("remove confused installation with provider connection")
	}
	input["version"] = 0
	feishuRequire(t, f.request("PUT", root, f.cookie, input), 409)
	input["version"] = 3
	feishuRequire(t, f.request("PUT", root, f.cookie, input), 200)
	if get(f.cookie).Installation.Enabled {
		t.Fatal("reinstall silently enabled")
	}
	testPluginRunAcceptance(t, f)
}

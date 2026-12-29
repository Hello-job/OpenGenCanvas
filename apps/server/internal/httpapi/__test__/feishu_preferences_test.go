package httpapitest

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"opengencanvas.local/server/internal/integrations/feishu"
)

func testFeishuSelections(t *testing.T, f *feishuFixture) {
	t.Helper()
	ctx := context.Background()
	resetFeishuLimit(t, f)
	current := func() feishu.Status {
		t.Helper()
		response := f.request("GET", "/api/v1/integrations/feishu", f.cookie, nil)
		feishuRequire(t, response, 200)
		var result feishu.Status
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	put := func(version int64, selected []string, code int) {
		t.Helper()
		feishuRequire(t, f.request("PUT", "/api/v1/integrations/feishu/capabilities", f.cookie,
			map[string]any{"version": version, "selectedCapabilities": selected}), code)
	}
	initial := current()
	if len(initial.SelectedCapabilities) != 4 || len(initial.Capabilities) != 4 {
		t.Fatal("existing connection did not retain all implemented capabilities")
	}
	root := "/api/v1/integrations/feishu/capabilities"
	feishuRequire(t, f.request("PUT", root, "", map[string]any{
		"version": initial.Version, "selectedCapabilities": []string{"browse_files"}}), 401)
	put(initial.Version, []string{"send_messages"}, 400)
	put(initial.Version, []string{"browse_files", "browse_files"}, 400)
	feishuRequire(t, f.request("PUT", root, f.cookie, map[string]any{"version": initial.Version}), 400)
	put(initial.Version, []string{"browse_files"}, 200)
	browse := current()
	if len(browse.Capabilities) != 1 || browse.Capabilities[0] != "browse_files" ||
		len(browse.GrantedCapabilities) != 4 || len(browse.MissingScopes) != 0 || browse.Version <= initial.Version {
		t.Fatal("provider grant and local execution selection were conflated")
	}
	put(initial.Version, []string{}, 409)
	if current().Version != browse.Version {
		t.Fatal("stale preference write changed authoritative state")
	}
	// A different signed-in account can only change its own preferences.
	feishuRequire(t, f.request("PUT", root, f.other, map[string]any{
		"version": 0, "selectedCapabilities": []string{}}), 200)
	if current().Version != browse.Version {
		t.Fatal("another account changed the owner's selection")
	}
	if err := f.db.ORM.Table("feishu_connections").Where("user_id=?", "feishu-user").
		Update("expires_at", time.Now().Add(-time.Minute)).Error; err != nil {
		t.Fatal(err)
	}
	f.provider.mu.Lock()
	before := f.provider.calls
	f.provider.mu.Unlock()
	_, err := f.service.ReadForAgent(ctx, "feishu-user", "https://tenant.feishu.cn/docx/document123")
	if !errors.Is(err, feishu.ErrCapability) {
		t.Fatal("disabled document tool used an existing provider grant", err)
	}
	feishuRequire(t, f.request("POST", "/api/v1/integrations/feishu/documents", f.cookie, map[string]string{
		"requestId": "a1111111-1111-4111-8111-111111111111", "url": "https://tenant.feishu.cn/wiki/knowledge123"}), 403)
	f.provider.mu.Lock()
	if f.provider.calls != before {
		t.Fatal("disabled tool triggered provider I/O or refreshed a token")
	}
	f.provider.expectedScopes = "offline_access space:document:retrieve"
	f.provider.authorizedScopes = f.provider.expectedScopes
	f.provider.mu.Unlock()
	id := "a2222222-2222-4222-8222-222222222222"
	guidedView(t, f.request("POST", "/api/v1/integrations/feishu/setup", f.cookie,
		setupInput(id, "authorization")))
	var frozen string
	if err := f.db.ORM.Table("feishu_setup_requests").Where("request_id=?", id).
		Select("requested_scopes").Scan(&frozen).Error; err != nil {
		t.Fatal(err)
	}
	if frozen != "offline_access space:document:retrieve" || strings.Contains(frozen, "docx:") {
		t.Fatal("authorization requested unselected scopes")
	}
	if view := f.pollGuided(t, id); view.State != "complete" {
		t.Fatal("a directory-only user grant was rejected")
	}
	directoryOnly := current()
	if len(directoryOnly.GrantedCapabilities) != 1 || directoryOnly.GrantedCapabilities[0] != "browse_files" {
		t.Fatal("directory-only consent claimed unrelated document permissions")
	}
	if err := f.db.ORM.Table("feishu_connections").Where("user_id=?", "feishu-user").
		Update("expires_at", time.Now().Add(-time.Minute)).Error; err != nil {
		t.Fatal(err)
	}
	page, err := f.service.ListFiles(ctx, "feishu-user", "", "", 0)
	if err != nil || len(page.Items) != 1 || page.Items[0].Readable {
		t.Fatal("directory-only refresh failed or advertised unselected reading", err)
	}
	id = "a4444444-4444-4444-8444-444444444444"
	guidedView(t, f.request("POST", "/api/v1/integrations/feishu/setup", f.cookie,
		setupInput(id, "authorization")))
	put(current().Version, []string{}, 200)
	empty := current()
	if len(empty.SelectedCapabilities) != 0 || len(empty.Capabilities) != 0 || len(empty.MissingScopes) != 0 {
		t.Fatal("empty selection did not disable every capability")
	}
	if view := f.pollGuided(t, id); view.State != "failed" {
		t.Fatal("preference change did not invalidate the pending authorization")
	}
	feishuRequire(t, f.request("POST", "/api/v1/integrations/feishu/setup", f.cookie,
		setupInput("a3333333-3333-4333-8333-333333333333", "authorization")), 400)
	if current().Version != empty.Version {
		t.Fatal("rejected empty authorization left partial writes")
	}
	put(empty.Version, []string{"read_docx_link", "read_wiki_docx_link", "search_documents", "browse_files"}, 200)
	f.provider.mu.Lock()
	f.provider.expectedScopes = ""
	f.provider.authorizedScopes = ""
	f.provider.mu.Unlock()
	resetFeishuLimit(t, f)
}

func resetFeishuLimit(t *testing.T, f *feishuFixture) {
	t.Helper()
	sum := sha256.Sum256([]byte("feishu:feishu-user"))
	if err := f.db.ORM.Exec("DELETE FROM auth_limits WHERE key = ?", hex.EncodeToString(sum[:])).Error; err != nil {
		t.Fatal(err)
	}
}

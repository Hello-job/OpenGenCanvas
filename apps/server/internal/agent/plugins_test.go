package agent

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/plugins"
)

func testFrozenPluginBindings(t *testing.T, s *Service, r Run, cookie string,
	blockRead func() (<-chan struct{}, func())) {
	t.Helper()
	ctx := context.Background()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	connect := func() {
		t.Helper()
		target, err := s.Feishu.Authorize(ctx, r.UserID, cookie)
		must(err)
		parsed, err := url.Parse(target)
		must(err)
		must(s.Feishu.Complete(ctx, r.UserID, cookie, parsed.Query().Get("state"), "fixture-code", ""))
	}
	status, err := s.Feishu.Status(ctx, r.UserID)
	must(err)
	_, err = s.Feishu.SaveCapabilities(ctx, r.UserID, cookie, status.Version,
		[]string{"read_docx_link", "read_wiki_docx_link", "search_documents", "browse_files"})
	must(err)
	connect()
	var session Session
	must(s.DB.ORM.First(&session, "id=?", r.SessionID).Error)
	var snap snapshot
	must(s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap))
	freeze := func(input Input) {
		t.Helper()
		must(s.DB.ORM.Transaction(func(tx *gorm.DB) error {
			return s.freezePlugins(tx, r.UserID, &session, input, &snap)
		}))
		var err error
		r.EncryptedSnapshot, err = s.Models.SealExecution(r.ID, snap)
		must(err)
		must(s.DB.ORM.Model(&r).Update("encrypted_snapshot", r.EncryptedSnapshot).Error)
	}
	invoke := func(name string, urls ...string) (json.RawMessage, error) {
		link := "https://tenant.feishu.cn/docx/document123"
		if len(urls) > 0 {
			link = urls[0]
		}
		args := raw(map[string]string{"url": link})
		request := rpc{CallID: id(), Name: name, Arguments: args}
		message := assistantMessage{Role: "assistant", StopReason: "toolUse", Content: []block{
			{Type: "toolCall", ID: request.CallID, Name: name, Arguments: args}}}
		must(s.message(s.DB.ORM, r.ID, "assistant", raw(message), message))
		return s.runtimeTool(ctx, r.ID, request)
	}
	freeze(Input{})
	if len(snap.Plugins) != 1 || snap.PluginProtocol != 1 {
		t.Fatal("run did not freeze enabled plugins")
	}
	// Refresh changes the credential version, not the frozen authorization generation.
	must(s.DB.ORM.Table("feishu_connections").Where("user_id=?", r.UserID).
		Update("expires_at", time.Now().Add(-time.Minute)).Error)
	result, err := invoke("feishu_read_document")
	must(err)
	if !strings.Contains(string(result), "Document text") {
		t.Fatalf("refresh invalidated binding: %s", result)
	}
	frozen := snap.Plugins[0]
	status, err = s.Feishu.Status(ctx, r.UserID)
	must(err)
	status, err = s.Feishu.SaveCapabilities(ctx, r.UserID, cookie, status.Version, []string{"read_docx_link"})
	must(err)
	freeze(Input{})
	_, err = s.Feishu.SaveCapabilities(ctx, r.UserID, cookie, status.Version,
		[]string{"read_docx_link", "read_wiki_docx_link", "search_documents", "browse_files"})
	must(err)
	result, err = invoke("feishu_read_document", "https://tenant.feishu.cn/wiki/document123")
	must(err)
	if !strings.Contains(string(result), "feishu_capability_disabled") {
		t.Fatalf("expanded capabilities entered frozen run: %s", result)
	}

	empty := []string{}
	freeze(Input{PluginIDs: &empty})
	if len(snap.Plugins) != 0 || session.PluginIDs == nil {
		t.Fatal("explicit empty selection inherited defaults")
	}
	_, err = invoke("feishu_read_document")
	if err == nil || err.Error() != "agent_tool_not_allowed" {
		t.Fatal("unselected tool was admitted")
	}
	freeze(Input{})
	if len(snap.Plugins) != 0 {
		t.Fatal("session selection was not retained")
	}
	selected := []string{"feishu"}
	freeze(Input{PluginIDs: &selected})
	for _, tool := range executionDefinitions(snap, Run{AgentID: "code", ParentRunID: &r.ID}) {
		if integrationTool(tool.Name) {
			t.Fatal("child gained plugin access")
		}
	}
	connect()
	result, err = invoke("feishu_read_document")
	must(err)
	if !strings.Contains(string(result), "plugin_authorization_changed") {
		t.Fatalf("old grant rebound: %s", result)
	}
	if err := s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		return s.pluginService().Validate(tx, r.UserID, frozen, "feishu_read_document")
	}); !errors.Is(err, plugins.ErrChanged) {
		t.Fatal("old binding survived reconnect")
	}
	freeze(Input{})
	view, err := s.pluginService().Get(ctx, r.UserID, "feishu")
	must(err)
	_, err = s.pluginService().Save(ctx, r.UserID, "feishu", view.Installation.Version, false, view.Installation.Tools)
	must(err)
	result, err = invoke("feishu_read_document")
	must(err)
	if !strings.Contains(string(result), "plugin_disabled") {
		t.Fatalf("disabled plugin executed: %s", result)
	}
	_, err = s.pluginService().Save(ctx, r.UserID, "feishu", view.Installation.Version+1, true, view.Installation.Tools)
	must(err)
	result, err = invoke("feishu_read_document")
	must(err)
	if !strings.Contains(string(result), "plugin_authorization_changed") {
		t.Fatal("reenable resurrected frozen grant")
	}
	freeze(Input{})
	entered, release := blockRead()
	done := make(chan json.RawMessage, 1)
	go func() {
		result, err := invoke("feishu_read_document")
		if err != nil {
			done <- raw(err.Error())
			return
		}
		done <- result
	}()
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		release()
		t.Fatal("plugin read did not reach provider")
	}
	view, err = s.pluginService().Get(ctx, r.UserID, "feishu")
	must(err)
	_, err = s.pluginService().Save(ctx, r.UserID, "feishu", view.Installation.Version, false, view.Installation.Tools)
	must(err)
	release()
	result = <-done
	if !strings.Contains(string(result), "plugin_disabled") || strings.Contains(string(result), "Document text") {
		t.Fatalf("in-flight result survived plugin disable: %s", result)
	}
}

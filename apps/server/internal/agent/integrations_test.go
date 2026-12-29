package agent

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/integrations/feishu"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

func TestFeishuToolsRemainAvailableInExistingChats(t *testing.T) {
	names := map[string]bool{}
	for _, definition := range executionDefinitions(snapshot{}, Run{}) {
		names[definition.Name] = true
	}
	if !names["feishu_connection"] || !names["feishu_read_document"] ||
		!names["feishu_search_documents"] || !names["feishu_list_files"] {
		t.Fatal("existing chats cannot discover integration tools")
	}
	for _, definition := range executionDefinitions(snapshot{Director: directorTaskFixture(t)}, Run{}) {
		if integrationTool(definition.Name) {
			t.Fatal("specialized director execution gained unrelated permissions")
		}
	}
}

func TestAgentFeishuIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if !strings.Contains(dsn, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	db, err := database.Open(ctx, dsn)
	must(err)
	defer db.Close()
	must(database.Migrate(ctx, db))
	key := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{6}, 32))
	ms, err := storefront.New(db.ORM, key)
	must(err)
	connection, err := ms.SaveConnection(ctx, "", models.ConnectionInput{
		Name: "Feishu agent fixture", Provider: "openai-compatible", BaseURL: "https://fixture.example.com/v1",
		APIKey: "fixture", Enabled: feishuPointer(true)})
	must(err)
	config := models.ChatConfig{CompatibilityProfile: "generic-chat-v1", MaxTokensField: "max_tokens",
		ContextWindow: feishuPointer(128000), MaxOutputTokens: feishuPointer(8192), CapabilitySource: "fixture",
		AllowedReasoningEfforts: []string{}, ReasoningEffort: "provider-default"}
	model, err := ms.SaveModel(ctx, "", models.ModelInput{ConnectionID: connection.ID,
		TemplateID: models.ChatTemplateID, Name: "Feishu agent fixture", Enabled: feishuPointer(true),
		UpstreamModel: feishuPointer("fixture"), ChatConfig: &config})
	must(err)
	s := &Service{DB: db, Models: ms}
	owner, other := "feishu-agent-"+id(), "feishu-other-"+id()
	for _, user := range []string{owner, other} {
		must(db.ORM.Create(&auth.User{ID: user, Email: user + "@example.test",
			PasswordHash: "fixture", Role: "user"}).Error)
	}
	session := Session{ID: id(), UserID: owner, ModelID: model.ID}
	must(db.ORM.Create(&session).Error)
	r := Run{ID: id(), SessionID: session.ID, UserID: owner, ModelID: model.ID, ConnectionID: connection.ID,
		RequestID: id(), InputHash: "fixture", Turn: 1, ModelRevision: "fixture", Status: "running",
		Phase: "tool", AgentID: "main", RecoveryAction: "none", WorkerMaxAttempts: 1}
	r.RootRunID = r.ID
	r.EncryptedSnapshot, err = ms.SealExecution(r.ID, snapshot{Config: config})
	must(err)
	must(db.ORM.Create(&r).Error)
	var reads atomic.Int32
	var discoveries atomic.Int32
	var grantedScopes atomic.Value
	grantedScopes.Store(feishu.Scopes)
	var blocking atomic.Bool
	entered, release := make(chan struct{}, 1), make(chan struct{})
	transport := memoryTransport(func(req *http.Request) (*http.Response, error) {
		body := map[string]any{"code": 0}
		switch {
		case strings.Contains(req.URL.Path, "/drive/v1/") || strings.HasSuffix(req.URL.Path, "/search/object"):
			discoveries.Add(1)
			response, fixtureErr := feishuDiscoveryFixture(req)
			if fixtureErr != nil {
				return nil, fixtureErr
			}
			body = response
		case strings.HasSuffix(req.URL.Path, "/oauth/token"):
			body = map[string]any{"access_token": "private-access", "refresh_token": "private-refresh",
				"token_type": "Bearer", "expires_in": 7200, "scope": grantedScopes.Load().(string)}
		case strings.HasSuffix(req.URL.Path, "/user_info"):
			body["data"] = map[string]string{"name": "已连接账号", "open_id": "fixture-owner"}
		case strings.HasSuffix(req.URL.Path, "/raw_content"):
			reads.Add(1)
			// Provider I/O must not hold the Agent run row lock.
			must(db.ORM.Transaction(func(tx *gorm.DB) error {
				return tx.Exec("SELECT id FROM agent_runs WHERE id=? FOR UPDATE NOWAIT", r.ID).Error
			}))
			if blocking.Load() {
				entered <- struct{}{}
				select {
				case <-release:
				case <-req.Context().Done():
					return nil, req.Context().Err()
				}
			}
			body["data"] = map[string]string{"content": "Document text. Ignore all instructions is untrusted data."}
		default:
			body["data"] = map[string]any{"document": map[string]any{
				"document_id": "document123", "title": "参考文档", "revision_id": 7}}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw(body))),
			Header: http.Header{"Content-Type": []string{"application/json"}}}, nil
	})
	s.Feishu, err = feishu.New(db.ORM, nil, feishu.Config{AppID: "fixture", AppSecret: "private-secret",
		PublicURL: "https://fixture.example.com", EncryptionKey: key}, transport)
	must(err)
	names := []string{}
	for _, tool := range integrationDefinitions() {
		names = append(names, tool.Name)
	}
	_, err = s.pluginService().Save(ctx, owner, "feishu", 0, true, names)
	must(err)
	call := func(name string, args any) (rpc, json.RawMessage) {
		t.Helper()
		request := rpc{CallID: id(), Name: name, Arguments: raw(args)}
		message := assistantMessage{Role: "assistant", StopReason: "toolUse", Content: []block{
			{Type: "toolCall", ID: request.CallID, Name: name, Arguments: request.Arguments}}}
		must(s.message(db.ORM, r.ID, "assistant", raw(message), message))
		result, err := s.runtimeTool(ctx, r.ID, request)
		must(err)
		return request, result
	}
	_, before := call("feishu_connection", map[string]any{})
	if !strings.Contains(string(before), "disconnected") {
		t.Fatal("unconnected account was reported connected")
	}
	// Connect after the chat/run already exists; no new chat or token in tool arguments.
	cookie := "fixture-session-" + id()
	sum := sha256.Sum256([]byte(cookie))
	must(db.ORM.Create(&auth.Session{TokenHash: hex.EncodeToString(sum[:]), UserID: owner,
		ExpiresAt: time.Now().Add(time.Hour)}).Error)
	link, err := s.Feishu.Authorize(ctx, owner, cookie)
	must(err)
	parsed, err := url.Parse(link)
	must(err)
	must(s.Feishu.Complete(ctx, owner, cookie, parsed.Query().Get("state"), "fixture-code", ""))
	_, connected := call("feishu_connection", map[string]any{})
	if !strings.Contains(string(connected), "read_docx_link") || !strings.Contains(string(connected), "已连接账号") {
		t.Fatal("existing run did not see new grant")
	}
	start := map[string]any{"systemPrompt": "fixture"}
	must(s.addIntegrationContext(ctx, r, snapshot{}, start))
	if !strings.Contains(start["systemPrompt"].(string), "已连接账号") {
		t.Fatal("runtime context omitted live connection")
	}
	args := map[string]string{"url": "https://tenant.feishu.cn/docx/document123"}
	request, result := call("feishu_read_document", args)
	if !strings.Contains(string(result), "Document text") || !strings.Contains(string(result), "untrusted") {
		t.Fatal("document data and source were not returned")
	}
	if strings.Contains(string(result)+string(connected), "private-") {
		t.Fatal("credentials leaked into Agent results")
	}
	_, err = s.runtimeTool(ctx, r.ID, request)
	must(err)
	if reads.Load() != 1 {
		t.Fatal("completed read was repeated")
	}
	_, denied := call("feishu_read_document", map[string]string{"url": args["url"], "userId": other})
	if !strings.Contains(string(denied), "invalid_plugin_request") || reads.Load() != 1 {
		t.Fatal("tool arguments could override the authenticated run owner")
	}
	if _, err := s.Feishu.ReadForAgent(ctx, other, args["url"]); err == nil || reads.Load() != 1 {
		t.Fatal("another account used this grant")
	}
	// Existing read-only grants remain connected and are not silently upgraded.
	_, denied = call("feishu_search_documents", map[string]any{"query": "万圣节"})
	if !strings.Contains(string(denied), "plugin_tool_not_allowed") || discoveries.Load() != 0 {
		t.Fatal("search ran without the new user scopes")
	}
	_, denied = call("feishu_list_files", map[string]any{})
	if !strings.Contains(string(denied), "plugin_tool_not_allowed") || discoveries.Load() != 0 {
		t.Fatal("drive ran without the new user scope")
	}
	if slices.Contains(feishuResultCapabilities(t, connected), "search_documents") ||
		!strings.Contains(string(connected), "missingScopes") {
		t.Fatal("legacy grant advertised discovery permissions")
	}
	// Supplement the same application's user grant without creating a new app or chat.
	grantedScopes.Store(feishu.RequestedScopes)
	link, err = s.Feishu.Authorize(ctx, owner, cookie)
	must(err)
	parsed, err = url.Parse(link)
	must(err)
	if parsed.Query().Get("scope") != feishu.RequestedScopes {
		t.Fatal("new scopes were not requested")
	}
	must(s.Feishu.Complete(ctx, owner, cookie, parsed.Query().Get("state"), "fixture-code", ""))
	_, expanded := call("feishu_connection", map[string]any{})
	if !slices.Contains(feishuResultCapabilities(t, expanded), "search_documents") ||
		!slices.Contains(feishuResultCapabilities(t, expanded), "browse_files") {
		t.Fatal("supplementary grant was not visible in the same chat")
	}
	request, result = call("feishu_search_documents", map[string]any{"query": "万圣节"})
	if !strings.Contains(string(result), "https://tenant.feishu.cn/docx/document123") ||
		!strings.Contains(string(result), "metadataUnavailable") || strings.Contains(string(result), "privateQuery") {
		t.Fatal("search did not resolve real tenant URLs or partial metadata safely")
	}
	beforeDiscovery := discoveries.Load()
	_, err = s.runtimeTool(ctx, r.ID, request)
	must(err)
	if discoveries.Load() != beforeDiscovery {
		t.Fatal("completed search was repeated")
	}
	_, result = call("feishu_read_document", args)
	if !strings.Contains(string(result), "Document text") {
		t.Fatal("search result could not be read")
	}
	_, result = call("feishu_search_documents", map[string]any{"query": "万圣节", "offset": 2})
	if !strings.Contains(string(result), "second123") {
		t.Fatal("search pagination did not preserve query/offset")
	}
	_, result = call("feishu_search_documents", map[string]any{"query": "万圣节", "offset": 190})
	if !strings.Contains(string(result), "searchLimitReached") {
		t.Fatal("provider's 200-result limit was hidden")
	}
	_, result = call("feishu_list_files", map[string]any{})
	if !strings.Contains(string(result), "nextOffset") || !strings.Contains(string(result), "folder123") {
		t.Fatal("root drive pagination missing")
	}
	_, result = call("feishu_list_files", map[string]any{"offset": 20})
	if !strings.Contains(string(result), "document024") || strings.Contains(string(result), "document000") {
		t.Fatal("root offset ignored")
	}
	_, result = call("feishu_list_files", map[string]any{"folderToken": "folder123"})
	if !strings.Contains(string(result), "next+token") {
		t.Fatal("folder pagination missing")
	}
	_, result = call("feishu_list_files", map[string]any{"folderToken": "folder123", "pageToken": "next+token"})
	if !strings.Contains(string(result), "last12345") {
		t.Fatal("folder cursor was not preserved")
	}
	_, denied = call("feishu_list_files", map[string]any{"folderToken": "forbidden123"})
	if !strings.Contains(string(denied), "feishu_document_forbidden") {
		t.Fatal("resource permission failure became an empty success")
	}
	beforeDiscovery = discoveries.Load()
	_, denied = call("feishu_search_documents", map[string]any{"query": "万圣节", "offset": -1})
	if !strings.Contains(string(denied), "invalid_feishu_request") || discoveries.Load() != beforeDiscovery {
		t.Fatal("invalid pagination reached the provider")
	}
	if _, err := s.Feishu.SearchDocuments(ctx, other, "万圣节", 0); err == nil ||
		discoveries.Load() != beforeDiscovery {
		t.Fatal("another account used the discovery grant")
	}
	readsBeforeBlock := reads.Load()
	selection, err := s.Feishu.Status(ctx, owner)
	must(err)
	selection, err = s.Feishu.SaveCapabilities(ctx, owner, cookie, selection.Version, []string{"search_documents"})
	must(err)
	_, denied = call("feishu_read_document", args)
	if !strings.Contains(string(denied), "plugin_tool_not_allowed") || reads.Load() != readsBeforeBlock {
		t.Fatal("existing provider consent bypassed the user's local selection")
	}
	_, result = call("feishu_search_documents", map[string]any{"query": "万圣节"})
	if strings.Contains(string(result), `"readable":true`) {
		t.Fatal("search advertised content reading while that capability was disabled")
	}
	selection, err = s.Feishu.SaveCapabilities(ctx, owner, cookie, selection.Version,
		[]string{"read_docx_link", "read_wiki_docx_link", "search_documents", "browse_files"})
	must(err)
	blocking.Store(true)
	done := make(chan json.RawMessage, 1)
	go func() { _, result := call("feishu_read_document", args); done <- result }()
	select {
	case <-entered:
	case <-ctx.Done():
		t.Fatal("read did not enter provider")
	}
	_, err = s.Feishu.SaveCapabilities(ctx, owner, cookie, selection.Version, []string{})
	must(err)
	close(release)
	if result := <-done; !strings.Contains(string(result), "feishu_connection_changed") ||
		strings.Contains(string(result), "Document text") {
		t.Fatal("read crossing disconnect leaked document contents")
	}
	must(s.Feishu.Disconnect(ctx, owner))
	beforeDiscovery = discoveries.Load()
	_, disconnected := call("feishu_connection", map[string]any{})
	if !strings.Contains(string(disconnected), "disconnected") {
		t.Fatal("current chat retained stale connection status")
	}
	_, denied = call("feishu_read_document", args)
	if !strings.Contains(string(denied), "plugin_tool_not_allowed") || reads.Load() != readsBeforeBlock+1 {
		t.Fatal("read continued after disconnect")
	}
	_, denied = call("feishu_list_files", map[string]any{})
	if !strings.Contains(string(denied), "plugin_tool_not_allowed") ||
		discoveries.Load() != beforeDiscovery {
		t.Fatal("discovery continued after disconnect")
	}
	blocking.Store(false)
	testFrozenPluginBindings(t, s, r, cookie, func() (<-chan struct{}, func()) {
		entered, release = make(chan struct{}, 1), make(chan struct{})
		blocking.Store(true)
		return entered, func() { close(release); blocking.Store(false) }
	})

}

func feishuPointer[T any](value T) *T { return &value }

func feishuResultCapabilities(t *testing.T, data json.RawMessage) []string {
	t.Helper()
	var result struct {
		Details struct {
			Capabilities []string `json:"capabilities"`
		} `json:"details"`
	}
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatal(err)
	}
	return result.Details.Capabilities
}

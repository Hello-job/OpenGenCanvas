package agent

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"os"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/jobs"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/skillruntime"
	"opengencanvas.local/server/internal/storefront"
)

type orchestrationFixture struct {
	s          *Service
	ctx        context.Context
	user       string
	model      models.PublicModel
	connection string
	config     models.ChatConfig
}

func newOrchestrationFixture(t *testing.T) *orchestrationFixture {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if !strings.Contains(dsn, "/opengencanvas_auth_test_") {
		t.Skip("isolated PostgreSQL required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	t.Cleanup(cancel)
	db, err := database.Open(ctx, dsn)
	requireOrchestration(t, err)
	t.Cleanup(func() { _ = db.Close() })
	requireOrchestration(t, database.Migrate(ctx, db))
	ms, err := storefront.New(db.ORM, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32)))
	requireOrchestration(t, err)
	enabled := true
	connection,
		err := ms.SaveConnection(ctx,
		"",
		models.ConnectionInput{Name: "Orchestration fixture",
			Provider: "openai-compatible",
			BaseURL:  "https://fixture.example.com/v1",
			APIKey:   "fixture",
			Enabled:  &enabled})
	requireOrchestration(t, err)
	window, output := 128000, 8192
	config := models.ChatConfig{CompatibilityProfile: "generic-chat-v1",
		MaxTokensField:          "max_tokens",
		ContextWindow:           &window,
		MaxOutputTokens:         &output,
		CapabilitySource:        "fixture",
		AllowedReasoningEfforts: []string{},
		ReasoningEffort:         "provider-default"}
	upstream := "fixture"
	model,
		err := ms.SaveModel(ctx,
		"",
		models.ModelInput{ConnectionID: connection.ID,
			TemplateID:    models.ChatTemplateID,
			Name:          "Orchestration fixture",
			Enabled:       &enabled,
			UpstreamModel: &upstream,
			ChatConfig:    &config})
	requireOrchestration(t, err)
	s := &Service{DB: db,
		Models: ms,
		SkillSandbox: skillruntime.Sandbox{Docker: "docker",
			Image: "opengencanvas-skill-runtime:local"}}
	s.Queue,
		err = jobs.NewWithQueues(db,
		slog.New(slog.NewTextHandler(io.Discard,
			nil)),
		jobs.Registration{Queue: "agents",
			Register: s.Register})
	requireOrchestration(t, err)
	user := "orchestration-" + id()
	requireOrchestration(t,
		db.ORM.Create(&auth.User{ID: user,
			Email:        user + "@example.test",
			PasswordHash: "fixture",
			Role:         "user"}).Error)
	return &orchestrationFixture{s: s,
		ctx:        ctx,
		user:       user,
		connection: connection.ID,
		config:     config,
		model:      models.PublicModel{ID: model.ID}}
}
func requireOrchestration(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func (f *orchestrationFixture) root(t *testing.T, text string) Run {
	t.Helper()
	session := Session{ID: id(), UserID: f.user, ModelID: f.model.ID, Revision: 1, Title: "Fixture"}
	requireOrchestration(t, f.s.DB.ORM.Create(&session).Error)
	r := Run{ID: id(),
		SessionID:         session.ID,
		UserID:            f.user,
		ModelID:           f.model.ID,
		ConnectionID:      f.connection,
		RequestID:         id(),
		InputHash:         "fixture",
		Turn:              1,
		ModelRevision:     "fixture",
		Status:            "running",
		Phase:             "tool",
		AgentID:           "main",
		RecoveryAction:    "none",
		WorkerMaxAttempts: 3}
	r.RootRunID = r.ID
	var err error
	r.EncryptedSnapshot,
		err = f.s.Models.SealExecution(r.ID,
		snapshot{OrchestrationVersion: 1,
			RuntimeRevision: runtimeRevision,
			Config:          f.config})
	requireOrchestration(t, err)
	requireOrchestration(t, f.s.DB.ORM.Create(&r).Error)
	requireOrchestration(t,
		f.s.message(f.s.DB.ORM,
			r.ID,
			"user",
			raw(map[string]string{"text": text}),
			map[string]any{"role": "user",
				"content": text}))
	return r
}
func (f *orchestrationFixture) proposal(t *testing.T, r Run, name string, args any) rpc {
	t.Helper()
	request := rpc{CallID: id(), Name: name, Arguments: raw(args)}
	a := assistantMessage{Role: "assistant",
		StopReason: "toolUse",
		Content: []block{{Type: "toolCall",
			ID:        request.CallID,
			Name:      name,
			Arguments: request.Arguments}}}
	requireOrchestration(t, f.s.message(f.s.DB.ORM, r.ID, "assistant", raw(a), a))
	return request
}
func (f *orchestrationFixture) call(t *testing.T, r Run, name string, args any) json.RawMessage {
	t.Helper()
	result, err := f.s.runtimeTool(f.ctx, r.ID, f.proposal(t, r, name, args))
	requireOrchestration(t, err)
	return result
}
func (f *orchestrationFixture) child(t *testing.T, parent Run) (Delegation, Run, rpc) {
	t.Helper()
	request := f.proposal(t,
		parent,
		"delegate_code",
		delegationInput{Title: "生成文本文件",
			Brief:  "Write result.txt containing hello, publish the file.",
			Inputs: []skillInputRef{}})
	_, err := f.s.runtimeTool(f.ctx, parent.ID, request)
	if !errors.Is(err, errPaused) {
		t.Fatalf("expected durable pause: %v", err)
	}
	var d Delegation
	var child Run
	requireOrchestration(t, f.s.DB.ORM.First(&d, "parent_run_id=?", parent.ID).Error)
	requireOrchestration(t, f.s.DB.ORM.First(&child, "id=?", d.ChildRunID).Error)
	requireOrchestration(t, f.s.DB.ORM.Model(&child).Update("status", "running").Error)
	child.Status = "running"
	return d, child, request
}
func TestAgentOrchestrationIntegration(t *testing.T) {
	f := newOrchestrationFixture(t)
	root := f.root(t, "生成一个文件，直接完成")
	d, child, delegate := f.child(t, root)
	var parent Run
	requireOrchestration(t, f.s.DB.ORM.First(&parent, "id=?", root.ID).Error)
	if parent.Status != "waiting_external" || parent.WaitKind != "delegation" {
		t.Fatal("parent did not release execution", parent)
	}
	sessions, err := f.s.Sessions(f.ctx, f.user, "", "")
	requireOrchestration(t, err)
	for _, session := range sessions {
		if session.ID == child.SessionID {
			t.Fatal("internal session leaked to chat list")
		}
	}
	_,
		err = continuationSession(f.s.DB.ORM,
		f.user,
		Input{SessionID: child.SessionID,
			ModelID:          child.ModelID,
			ExpectedRevision: 1})
	if !errors.Is(err, ErrInvalid) {
		t.Fatal("public turn accepted in child", err)
	}
	for _, tool := range []string{"delegate_code",
		"ogc_create_media",
		"execute_skill_script",
		"manage_memory",
		"feishu_connection"} {
		_, err = f.s.runtimeTool(f.ctx, child.ID, f.proposal(t, child, tool, map[string]any{}))
		if err == nil || err.Error() != "agent_tool_not_allowed" {
			t.Fatal("child escaped role", tool, err)
		}
	}
	checkpoint := map[string]any{"expectedRevision": 0,
		"readme":   "Writes result.txt; run Python offline.",
		"language": "python",
		"source":   "from pathlib import Path\nPath('/workspace/out/result.txt').write_text('hello')",
		"files":    map[string]string{},
		"args":     []string{}}
	if result := f.call(t, child, "code_checkpoint", checkpoint); bytes.Contains(result, []byte(`"isError":true`)) {
		t.Fatal(string(result))
	}
	if result := f.call(t,
		child,
		"code_publish",
		map[string]any{"expectedRevision": 1}); !bytes.Contains(result,
		[]byte("code_successful_output_required")) {
		t.Fatal("untested output published", string(result))
	}
	runCall := f.proposal(t, child, "code_run", map[string]any{"expectedRevision": 1})
	result, err := f.s.runtimeTool(f.ctx, child.ID, runCall)
	requireOrchestration(t, err)
	if bytes.Contains(result, []byte(`"isError":true`)) {
		t.Fatal("real sandbox failed", string(result))
	}
	replay, err := f.s.runtimeTool(f.ctx, child.ID, runCall)
	requireOrchestration(t, err)
	var originalValue, replayValue any
	requireOrchestration(t, json.Unmarshal(result, &originalValue))
	requireOrchestration(t, json.Unmarshal(replay, &replayValue))
	if hash(originalValue) != hash(replayValue) {
		t.Fatal("duplicate code call changed its receipt")
	}
	result = f.call(t, child, "code_publish", map[string]any{"expectedRevision": 1})
	if bytes.Contains(result, []byte(`"isError":true`)) {
		t.Fatal(string(result))
	}
	var publication CodePublication
	requireOrchestration(t, f.s.DB.ORM.First(&publication, "run_id=?", child.ID).Error)
	if len(publication.Files) != 1 {
		t.Fatal("outputs missing", publication)
	}
	_, body, err := f.s.SkillOutput(f.ctx, f.user, publication.Files[0].ID)
	requireOrchestration(t, err)
	if string(body) != "hello" {
		t.Fatal("wrong published bytes")
	}
	requireOrchestration(t, f.s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&child, "id=?", child.ID).Error; err != nil {
			return err
		}
		return f.s.finishTx(tx, &child, "")
	}))
	requireOrchestration(t,
		f.s.pollContinuation(f.ctx,
			Args{RunID: parent.ID,
				Generation: parent.ExecutionGeneration,
				Poll:       true}))
	requireOrchestration(t, f.s.DB.ORM.First(&parent, "id=?", root.ID).Error)
	if parent.Status != "queued" || parent.ExecutionGeneration != 1 {
		t.Fatal("parent not resumed", parent)
	}
	if _, err := f.s.runtimeTool(context.WithValue(f.ctx, generationKey{}, int64(0)), parent.ID, delegate); err == nil {
		t.Fatal("stale worker executed")
	}
	requireOrchestration(t, f.s.DB.ORM.Model(&parent).Update("status", "running").Error)
	result, err = f.s.runtimeTool(f.ctx, parent.ID, delegate)
	requireOrchestration(t, err)
	if !bytes.Contains(result, []byte(publication.ID)) {
		t.Fatal("parent did not receive publication", string(result))
	}
	detail, err := f.s.Run(f.ctx, f.user, parent.ID, false)
	requireOrchestration(t, err)
	if len(detail.Delegations) != 1 || detail.Delegations[0].ID != d.ID {
		t.Fatal("missing child projection")
	}
	events, err := f.s.SessionEvents(f.ctx, f.user, parent.SessionID, 0, 100)
	requireOrchestration(t, err)
	found := false
	for _, event := range events.Events {
		if event.RunID == child.ID && event.RootRunID == parent.ID {
			found = true
		}
	}
	if !found {
		t.Fatal("child events missing from root stream")
	}
	if _, err = f.s.Run(f.ctx, "foreign", child.ID, false); !errors.Is(err, ErrNotFound) {
		t.Fatal("foreign child access", err)
	}
	_, err = f.s.Stop(f.ctx, f.user, parent.ID)
	requireOrchestration(t, err)
}
func TestAgentOrchestrationRollbackAndCancel(t *testing.T) {
	f := newOrchestrationFixture(t)
	root := f.root(t, "生成文件")
	proposal := f.proposal(t,
		root,
		"delegate_code",
		delegationInput{Title: "代码",
			Brief:  "Produce a file",
			Inputs: []skillInputRef{}})
	queue := f.s.Queue
	f.s.Queue = nil
	_, err := f.s.runtimeTool(f.ctx, root.ID, proposal)
	if !errors.Is(err, ErrUnavailable) {
		t.Fatal("queue failure was hidden", err)
	}
	var projects, children int64
	requireOrchestration(t,
		f.s.DB.ORM.Model(&CodeProject{}).Where("session_id=?",
			root.SessionID).Count(&projects).Error)
	requireOrchestration(t, f.s.DB.ORM.Model(&Run{}).Where("parent_run_id=?", root.ID).Count(&children).Error)
	if projects != 0 || children != 0 {
		t.Fatal("delegation did not roll back", projects, children)
	}
	f.s.Queue = queue
	_, err = f.s.runtimeTool(f.ctx, root.ID, proposal)
	if !errors.Is(err, errPaused) {
		t.Fatal(err)
	}
	var child Run
	requireOrchestration(t, f.s.DB.ORM.First(&child, "parent_run_id=?", root.ID).Error)
	requireOrchestration(t, f.s.DB.ORM.Model(&child).Update("status", "running").Error)
	question := f.proposal(t,
		child,
		"request_user_input",
		map[string]any{"questions": []Question{{ID: "format",
			Title: "文件格式",
			Options: []QuestionOption{{ID: "txt",
				Label: "TXT"}}}}})
	_, err = f.s.runtimeTool(f.ctx, child.ID, question)
	if !errors.Is(err, errPaused) {
		t.Fatal(err)
	}
	_, err = f.s.Stop(f.ctx, f.user, root.ID)
	requireOrchestration(t, err)
	var item Interaction
	requireOrchestration(t, f.s.DB.ORM.First(&item, "run_id=?", child.ID).Error)
	if item.Status != "cancelled" {
		t.Fatal("child question survived parent stop")
	}
	_,
		err = f.s.AnswerInteraction(f.ctx,
		f.user,
		item.ID,
		InteractionResponse{RequestID: id(),
			ExpectedRevision: item.Revision,
			Answers: []Answer{{QuestionID: "format",
				OptionIDs: []string{"txt"}}}})
	if !errors.Is(err, ErrConflict) {
		t.Fatal("stopped child resumed", err)
	}
	requireOrchestration(t, f.s.DB.ORM.First(&child, "id=?", child.ID).Error)
	if child.Status != "cancelled" {
		t.Fatal("child not cancelled", child.Status)
	}
}

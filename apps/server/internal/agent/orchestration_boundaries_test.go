package agent

import (
	"bytes"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"testing"
	"time"
)

func TestAgentRolePermissions(t *testing.T) {
	parent := id()
	code := Run{AgentID: "code", ParentRunID: &parent, RootRunID: parent}
	names := map[string]bool{}
	for _, tool := range executionDefinitions(snapshot{OrchestrationVersion: 1}, code) {
		names[tool.Name] = true
	}
	for _, name := range []string{"code_checkpoint",
		"code_run",
		"code_publish",
		"request_user_input",
		"update_todo_list"} {
		if !names[name] {
			t.Fatal("missing code tool", name)
		}
	}
	for _, name := range []string{"delegate_code",
		"ogc_create_media",
		"ogc_propose_edits",
		"manage_memory",
		"feishu_connection"} {
		if names[name] {
			t.Fatal("privilege escalation", name)
		}
	}
	if len(executionDefinitions(snapshot{}, code)) != 0 {
		t.Fatal("unversioned snapshot granted code role")
	}
	for _, tool := range executionDefinitions(snapshot{OrchestrationVersion: 1}, Run{AgentID: "main"}) {
		if tool.Name == "code_run" {
			t.Fatal("main bypasses child boundary")
		}
	}
	if runBudgetID(code) != parent {
		t.Fatal("child gained another budget")
	}
	for _, text := range []string{"这次试试暖色", "不要记住暖色", "他说“记住暖色”是什么意思", "remembered styles"} {
		if explicitMemoryIntent(text, explicitMemoryInput{Action: "save", Evidence: text}) {
			t.Fatal("implicit memory consent", text)
		}
	}
	if explicitMemoryIntent("不要记住暖色", explicitMemoryInput{Action: "save", Evidence: "记住暖色"}) {
		t.Fatal("negation stripped")
	}
}
func TestAgentExplicitMemoryIntegration(t *testing.T) {
	f := newOrchestrationFixture(t)
	r := f.root(t, "请记住：我偏好中性深色。删除记忆：这个画布的旧偏好。")
	args := explicitMemoryInput{Action: "save", Scope: "user", Content: "偏好中性深色", Evidence: "请记住：我偏好中性深色。"}
	request := f.proposal(t, r, "manage_memory", args)
	result, err := f.s.runtimeTool(f.ctx, r.ID, request)
	requireOrchestration(t, err)
	if bytes.Contains(result, []byte(`"isError":true`)) {
		t.Fatal(string(result))
	}
	_, err = f.s.runtimeTool(f.ctx, r.ID, request)
	requireOrchestration(t, err)
	rows, err := f.s.explicitMemoryContext(f.ctx, r)
	requireOrchestration(t, err)
	if len(rows) != 1 || rows[0].Revision != 1 {
		t.Fatal("write replay was not idempotent", rows)
	}
	args.ID, args.ExpectedRevision = rows[0].ID, 0
	if result = f.call(t, r, "manage_memory", args); !bytes.Contains(result, []byte("memory_revision_changed")) {
		t.Fatal("stale memory overwrite")
	}
	args.ExpectedRevision = 1
	args.Action, args.Content, args.Evidence = "delete", "", "删除记忆：这个画布的旧偏好。"
	result = f.call(t, r, "manage_memory", args)
	if bytes.Contains(result, []byte(`"isError":true`)) {
		t.Fatal(string(result))
	}
	rows, err = f.s.explicitMemoryContext(f.ctx, r)
	requireOrchestration(t, err)
	if len(rows) != 1 || !rows[0].Deleted || rows[0].Content != "" || rows[0].Revision != 2 {
		t.Fatal("delete tombstone missing", rows)
	}
	foreign := r
	foreign.UserID = "foreign"
	if _, err = f.s.explicitMemoryContext(f.ctx, foreign); err == nil {
		t.Fatal("foreign memory access")
	}
	temporary := f.root(t, "这次试试红色")
	args = explicitMemoryInput{Action: "save", Scope: "user", Content: "偏好红色", Evidence: "这次试试红色"}
	if result = f.call(t,
		temporary,
		"manage_memory",
		args); !bytes.Contains(result,
		[]byte("memory_explicit_instruction_required")) {
		t.Fatal("temporary preference persisted")
	}
	var snap snapshot
	requireOrchestration(t, f.s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap))
	snap.Memory = &memorySnapshot{}
	f.s.writeMemoryAfterExecution(f.ctx, r, snap)
	var count int64
	requireOrchestration(t,
		f.s.DB.ORM.Model(&memoryOperation{}).Where("run_id=? AND action='add'",
			r.ID).Count(&count).Error)
	if count != 0 {
		t.Fatal("new runtime auto-extracted memory")
	}
}
func TestAgentDeliverableReviewIntegration(t *testing.T) {
	f := newOrchestrationFixture(t)
	r := f.root(t, "写完草稿后等我确认")
	artifact := Artifact{ID: id(), SessionID: r.SessionID, RunID: r.ID, Title: "草稿", Content: "第一版"}
	requireOrchestration(t, f.s.DB.ORM.Create(&artifact).Error)
	subject := ReviewSubject{Kind: "draft", ID: artifact.ID, Revision: hash(artifact.Content)}
	request := f.proposal(t, r, "review_deliverable", subject)
	_, err := f.s.runtimeTool(f.ctx, r.ID, request)
	if !errors.Is(err, errPaused) {
		t.Fatal("review did not pause", err)
	}
	var item Interaction
	requireOrchestration(t, f.s.DB.ORM.First(&item, "run_id=?", r.ID).Error)
	answer := InteractionResponse{RequestID: id(),
		ExpectedRevision: 1,
		Answers: []Answer{{QuestionID: "review",
			OptionIDs: []string{"accept"}}}}
	// Simulate a revision race; an answer must validate the bound bytes, not just the interaction ID.
	requireOrchestration(t, f.s.DB.ORM.Model(&artifact).Update("content", "第二版").Error)
	_, err = f.s.AnswerInteraction(f.ctx, f.user, item.ID, answer)
	if !errors.Is(err, ErrConflict) {
		t.Fatal("old acceptance approved changed content", err)
	}
	requireOrchestration(t, f.s.DB.ORM.Model(&artifact).Update("content", "第一版").Error)
	accepted, err := f.s.AnswerInteraction(f.ctx, f.user, item.ID, answer)
	requireOrchestration(t, err)
	if accepted.Status != "answered" || accepted.Revision != 2 {
		t.Fatal(accepted)
	}
	_, err = f.s.AnswerInteraction(f.ctx, f.user, item.ID, answer)
	requireOrchestration(t, err)
	answer.RequestID = id()
	_, err = f.s.AnswerInteraction(f.ctx, f.user, item.ID, answer)
	if !errors.Is(err, ErrConflict) {
		t.Fatal("answered review accepted twice", err)
	}
	requireOrchestration(t, f.s.DB.ORM.First(&r, "id=?", r.ID).Error)
	if r.Status != "queued" || r.ExecutionGeneration != 1 {
		t.Fatal("duplicate resume", r)
	}
	var step Step
	requireOrchestration(t, f.s.DB.ORM.First(&step, item.StepID).Error)
	if step.Name != "review_deliverable" || step.Status != "completed" {
		t.Fatal("wrong completion tool identity", step)
	}
	var result map[string]any
	requireOrchestration(t, json.Unmarshal(step.Result, &result))
	if result["isError"] != false {
		t.Fatal("acceptance result failed")
	}
}
func TestAgentOrchestrationUnknownAndExpiry(t *testing.T) {
	f := newOrchestrationFixture(t)
	r := f.root(t, "生成文件")
	_, child, request := f.child(t, r)
	unknown := Step{RunID: child.ID,
		Kind:        "model",
		CallID:      "unknown",
		Name:        "model",
		Status:      "sending",
		Outcome:     "pending",
		InputHash:   "unknown",
		Attempt:     1,
		MaxAttempts: 1}
	requireOrchestration(t, f.s.DB.ORM.Create(&unknown).Error)
	requireOrchestration(t,
		f.s.DB.ORM.Transaction(func(tx *gorm.DB) error {
			return f.s.finishTx(tx,
				&child,
				"agent_worker_interrupted")
		}))
	if child.Status != "uncertain" {
		t.Fatal("unknown upstream became retryable", child)
	}
	requireOrchestration(t, f.s.pollContinuation(f.ctx, Args{RunID: r.ID, Generation: 0, Poll: true}))
	requireOrchestration(t, f.s.DB.ORM.Model(&r).Update("status", "running").Error)
	result, err := f.s.runtimeTool(f.ctx, r.ID, request)
	requireOrchestration(t, err)
	if !bytes.Contains(result, []byte(`"status":"uncertain"`)) {
		t.Fatal("lost unknown child result", string(result))
	}
	requireOrchestration(t, f.s.DB.ORM.First(&r, "id=?", r.ID).Error)
	requireOrchestration(t, f.s.DB.ORM.Transaction(func(tx *gorm.DB) error { return f.s.finishTx(tx, &r, "") }))
	if r.Status != "uncertain" || r.RecoveryAction != "check_result" {
		t.Fatal("parent falsely succeeded", r)
	}
	expiring := f.root(t, "生成另一个文件")
	_, queued, _ := f.child(t, expiring)
	requireOrchestration(t, f.s.DB.ORM.Model(&expiring).Update("wait_expires_at", time.Now().Add(-time.Minute)).Error)
	requireOrchestration(t, f.s.pollContinuation(f.ctx, Args{RunID: expiring.ID, Generation: 0, Poll: true}))
	requireOrchestration(t, f.s.DB.ORM.First(&queued, "id=?", queued.ID).Error)
	if active(queued) {
		t.Fatal("expired parent left an orphan child")
	}
}

func TestAgentOrchestrationSharedBudget(t *testing.T) {
	f := newOrchestrationFixture(t)
	root := f.root(t, "创建文件")
	_, child, _ := f.child(t, root)
	unrelated := f.root(t, "无关任务")
	for _, r := range []Run{root, child, unrelated} {
		step := Step{RunID: r.ID, Kind: "model", CallID: id(), Name: "model", Status: "completed",
			Outcome: "success", InputHash: id(), Attempt: 1, MaxAttempts: 1}
		requireOrchestration(t, f.s.DB.ORM.Create(&step).Error)
	}
	policy := platform.Defaults()
	policy.Task.AgentModelCalls = 2
	policy.Task.AgentRunTimeoutSeconds = 10
	snap := snapshot{Policy: &policy}
	for _, r := range []Run{root, child} {
		if err := checkModelBudget(f.s.DB.ORM, r, snap); err == nil || err.Error() != "agent_model_limit" {
			t.Fatal("delegation reset root model budget", err)
		}
	}
	requireOrchestration(t, checkModelBudget(f.s.DB.ORM, unrelated, snap))
	requireOrchestration(t, f.s.DB.ORM.Model(&root).Update("execution_milliseconds", 6000).Error)
	requireOrchestration(t, f.s.DB.ORM.Model(&child).Update("execution_milliseconds", 5000).Error)
	remaining, err := remainingExecution(f.s.DB.ORM, child, snap)
	requireOrchestration(t, err)
	if remaining != -time.Second {
		t.Fatal("delegation reset root execution deadline", remaining)
	}
	f.s.RuntimePath = "not-executed"
	requireOrchestration(t, f.s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		_, claimed, err := f.s.startExecution(tx, &child, snap)
		if claimed {
			t.Fatal("exhausted tree started another process")
		}
		return err
	}))
	if child.Status != "failed" || child.ErrorCode != "agent_timeout" {
		t.Fatal("exhausted child was not finalized", child.Status, child.ErrorCode)
	}
}

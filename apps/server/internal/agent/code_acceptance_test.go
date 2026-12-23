package agent

import (
	"bytes"
	"errors"
	"strings"
	"testing"

	"gorm.io/gorm"
)

func TestAgentCodeRequirementParsing(t *testing.T) {
	for _, text := range []string{
		"示例：文件 result.txt：严格 25 字节，不得追加换行",
		"```\n文件 result.txt：严格 25 字节，不得追加换行\n```",
		"请解释什么是严格 25 字节", "附件里写着严格 25 字节",
	} {
		spec, _, err := resolveCodeRequirement(Input{Text: text})
		if err != nil || spec != nil {
			t.Fatalf("interpreted arbitrary content: %q", text)
		}
	}
	spec, source, err := resolveCodeRequirement(Input{Text: "文件 result.txt：严格 25 字节，不得追加换行"})
	if err != nil || spec == nil || *spec.ByteLength != 25 || !spec.NoTrailingNewline || source != "directive" {
		t.Fatal(spec, source, err)
	}
	for _, text := range []string{
		"文件 ../result.txt：严格 25 字节", "文件 result.txt：严格 999999999999999999999 字节",
	} {
		if _, _, err := resolveCodeRequirement(Input{Text: text}); !errors.Is(err, ErrInvalid) {
			t.Fatal(text, err)
		}
	}
	missingLength := Input{CodeRequirement: &CodeRequirementInput{Path: "a"}}
	if _, _, err := resolveCodeRequirement(missingLength); !errors.Is(err, ErrInvalid) {
		t.Fatal("missing byte count accepted")
	}
}

func harnessRoot(t *testing.T, f *orchestrationFixture) Run {
	t.Helper()
	text := "文件 result.txt：严格 25 字节，不得追加换行"
	r := f.root(t, text)
	spec, _, err := resolveCodeRequirement(Input{Text: text})
	requireOrchestration(t, err)
	var snap snapshot
	requireOrchestration(t, f.s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap))
	snap.CodeRequirementID, snap.CodeRequirementHash = id(), hash(spec)
	snap.CodeRepairLimit, snap.RuntimeRevision = 2, codeAcceptanceRuntime
	r.EncryptedSnapshot, err = f.s.Models.SealExecution(r.ID, snap)
	requireOrchestration(t, err)
	requireOrchestration(t, f.s.DB.ORM.Model(&r).Update("encrypted_snapshot", r.EncryptedSnapshot).Error)
	requireOrchestration(t, f.s.saveCodeRequirement(f.s.DB.ORM, r, snap, Input{Text: text}))
	return r
}

func harnessProgram(revision int64, newline bool) map[string]any {
	text := "OpenMera orchestration OK"
	// The baseline is exactly 25 bytes; the original live regression added byte 26.
	if newline {
		text += "\n"
	}
	return map[string]any{"expectedRevision": revision, "language": "python", "readme": "Write result.txt",
		"source": "from pathlib import Path\nPath('/workspace/out/result.txt').write_bytes(" +
			string(raw(text)) + ".encode('utf-8'))", "files": map[string]string{}, "args": []string{}}
}

func TestAgentCodeAcceptanceDatabase(t *testing.T) {
	f := newOrchestrationFixture(t)
	r := harnessRoot(t, f)
	d, child, _ := f.child(t, r) // The deliberately different brief cannot relax the root requirement.
	prompt, err := f.s.codeRequirementPrompt(f.s.DB.ORM, child)
	requireOrchestration(t, err)
	if !strings.Contains(prompt, `"byteLength":25`) {
		t.Fatal(prompt)
	}
	for revision := int64(1); revision <= 2; revision++ {
		f.call(t, child, "code_checkpoint", harnessProgram(revision-1, revision == 1))
		result := f.call(t, child, "code_run", map[string]any{"expectedRevision": revision})
		if revision == 1 && !bytes.Contains(result, []byte("code_output_bytes_mismatch")) {
			t.Fatal("bad output accepted", string(result))
		}
		read := f.call(t, child, "code_read_output", map[string]any{"expectedRevision": revision, "path": "result.txt"})
		if !bytes.Contains(read, []byte(`"complete":true`)) {
			t.Fatal(string(read))
		}
		publication := f.call(t, child, "code_publish", map[string]any{"expectedRevision": revision})
		if revision == 1 && !bytes.Contains(publication, []byte("code_acceptance_required")) {
			t.Fatal("bad version published", string(publication))
		}
		if revision == 2 && bytes.Contains(publication, []byte(`"isError":true`)) {
			t.Fatal(string(publication))
		}
	}
	first := f.call(t, child, "code_publish", map[string]any{"expectedRevision": 2})
	second := f.call(t, child, "code_publish", map[string]any{"expectedRevision": 2})
	if !bytes.Equal(first, second) {
		t.Fatal("publication was not idempotent")
	}
	passed, err := f.s.codeAcceptanceSatisfied(f.s.DB.ORM, r)
	requireOrchestration(t, err)
	if !passed {
		t.Fatal("root did not accept corrected output")
	}
	var publication CodePublication
	requireOrchestration(t, f.s.DB.ORM.First(&publication, "run_id=?", child.ID).Error)
	var output skillOutput
	requireOrchestration(t, f.s.DB.ORM.First(&output, "id=?", publication.Files[0].ID).Error)
	if len(output.Data) != 25 || output.Data[24] != 'K' {
		t.Fatal("actual bytes", len(output.Data))
	}
	// A forged user or an unrelated output never expands the delegated reader's scope.
	other := child
	other.UserID = "someone-else"
	if _, _, err := codeProjectForRun(f.s.DB.ORM, other); err == nil {
		t.Fatal("cross-owner project")
	}
	if _, err := f.s.codeRequirement(f.s.DB.ORM, other); err == nil {
		t.Fatal("cross-owner requirement")
	}
	read := f.call(t, child, "code_read_output", map[string]any{"expectedRevision": 2, "path": "../result.txt"})
	if !bytes.Contains(read, []byte(`"isError":true`)) {
		t.Fatal("traversal allowed")
	}
	// A changed immutable blob cannot reuse an earlier passed record.
	original := append([]byte(nil), output.Data...)
	changedBytes := []byte(strings.Repeat("x", 25))
	requireOrchestration(t, f.s.DB.ORM.Model(&output).Update("data", changedBytes).Error)
	evidenceErr := f.s.validateCodePublication(f.s.DB.ORM, child, publication)
	if evidenceErr == nil || evidenceErr.Error() != "code_acceptance_evidence_changed" {
		t.Fatal("stale evidence", evidenceErr)
	}
	requireOrchestration(t, f.s.DB.ORM.Model(&output).Update("data", original).Error)
	f.call(t, child, "code_checkpoint", harnessProgram(2, false))
	// Identical checkpoint does not advance; change source to actually create a new version.
	program := harnessProgram(2, false)
	program["readme"] = "A new revision invalidates prior evidence"
	f.call(t, child, "code_checkpoint", program)
	passed, err = f.s.codeAcceptanceSatisfied(f.s.DB.ORM, r)
	requireOrchestration(t, err)
	if passed {
		t.Fatal("new revision reused old pass")
	}
	_, err = f.s.reviewRevision(f.s.DB.ORM, r,
		ReviewSubject{Kind: "code", ID: publication.ID, Revision: "2"})
	if err == nil {
		t.Fatal("stale review accepted")
	}
	var count int64
	requireOrchestration(t, f.s.DB.ORM.Model(&DeliverableCheck{}).
		Where("project_id=?", d.ProjectID).Count(&count).Error)
	if count != 2 {
		t.Fatal("check replay created duplicate evidence", count)
	}
}

func TestAgentCodeAcceptanceRepairLimit(t *testing.T) {
	f := newOrchestrationFixture(t)
	r := harnessRoot(t, f)
	_, child, _ := f.child(t, r)
	for revision := int64(1); revision <= 4; revision++ {
		program := harnessProgram(revision-1, true)
		program["readme"] = strings.Repeat("revision ", int(revision))
		f.call(t, child, "code_checkpoint", program)
		out := f.call(t, child, "code_run", map[string]any{"expectedRevision": revision})
		if revision == 4 && !bytes.Contains(out, []byte("code_repair_limit")) {
			t.Fatal(string(out))
		}
	}
	var executions int64
	requireOrchestration(t, f.s.DB.ORM.Model(&CodeExecution{}).Where("run_id=?", child.ID).Count(&executions).Error)
	if executions != 3 {
		t.Fatal("repair allowance reset", executions)
	}
	requireOrchestration(t, f.s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		var err error
		child, err = lockRun(tx, child.ID)
		if err != nil {
			return err
		}
		return f.s.finishTx(tx, &child, "")
	}))
	if child.Status != "blocked" {
		t.Fatal("false success", child.Status)
	}
}

func TestAgentCodeAcceptanceCompletionAndCompaction(t *testing.T) {
	f := newOrchestrationFixture(t)
	r := harnessRoot(t, f)
	for attempt := 0; attempt < 3; attempt++ {
		message := assistantMessage{Role: "assistant", StopReason: "stop",
			Content: []block{{Type: "text", Text: "Completed"}}}
		requireOrchestration(t, f.s.message(f.s.DB.ORM, r.ID, "assistant", raw(message), message))
		feedback, err := f.s.checkCompletion(f.ctx, r.ID)
		if attempt == 2 {
			if err == nil || err.Error() != "code_repair_limit" {
				t.Fatal("unbounded correction", err)
			}
			break
		}
		requireOrchestration(t, err)
		replayed, err := f.s.checkCompletion(f.ctx, r.ID)
		requireOrchestration(t, err)
		if !bytes.Equal(feedback, replayed) {
			t.Fatal("duplicate feedback consumed allowance")
		}
		last, err := lastAssistant(f.s.DB.ORM, r.ID)
		requireOrchestration(t, err)
		receivedCompaction(t, f.s.DB.ORM, r.ID, id())
		requireOrchestration(t, f.s.saveCompaction(f.ctx, r,
			raw(map[string]any{"firstKeptMessageId": last.ID, "summary": "Old brief allowed extra newline"})))
		stored, err := f.s.modelContext(f.ctx, r)
		requireOrchestration(t, err)
		if !strings.Contains(stored.Feedback, "not complete") {
			t.Fatal("lost durable correction")
		}
		var snap snapshot
		requireOrchestration(t, f.s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap))
		start, err := f.s.executionStart(f.ctx, r, snap, stored.Messages, nil)
		requireOrchestration(t, err)
		if !strings.Contains(start["systemPrompt"].(string), `"byteLength":25`) {
			t.Fatal("compaction weakened frozen requirement")
		}
	}
	var count int64
	requireOrchestration(t, f.s.DB.ORM.Model(&Message{}).Where("run_id=? AND role='user'", r.ID).Count(&count).Error)
	if count != 1 {
		t.Fatal("diagnostics forged user messages")
	}
}

func TestAgentCodeAcceptanceUnknownAndLegacy(t *testing.T) {
	f := newOrchestrationFixture(t)
	legacy := f.root(t, "ordinary task")
	passed, err := f.s.codeAcceptanceSatisfied(f.s.DB.ORM, legacy)
	requireOrchestration(t, err)
	if !passed {
		t.Fatal("legacy contract changed")
	}
	r := harnessRoot(t, f)
	_, child, _ := f.child(t, r)
	f.call(t, child, "code_checkpoint", harnessProgram(0, false))
	request := f.proposal(t, child, "code_run", map[string]any{"expectedRevision": 1})
	requireOrchestration(t, f.s.DB.ORM.Transaction(func(tx *gorm.DB) error {
		if err := f.s.startTool(tx, child.ID, request.CallID, request.Name, request.Arguments); err != nil {
			return err
		}
		return f.s.claimCodeExecution(tx, child.ID, request, &codeAttempt{})
	}))
	// Simulate a lost worker after dispatch; no second sandbox execution may be granted, even for a new version.
	var execution CodeExecution
	requireOrchestration(t, f.s.DB.ORM.First(&execution, "run_id=?", child.ID).Error)
	requireOrchestration(t, f.s.DB.ORM.Model(&execution).Update("status", "uncertain").Error)
	available, err := f.s.codeRepairAvailable(f.s.DB.ORM, child)
	if available || err == nil || err.Error() != "agent_result_uncertain" {
		t.Fatal(available, err)
	}
	var snap snapshot
	requireOrchestration(t, f.s.Models.OpenExecution(child.ID, child.EncryptedSnapshot, &snap))
	requirement, err := f.s.codeRequirement(f.s.DB.ORM, child)
	requireOrchestration(t, err)
	changed := int64(26)
	requirement.Spec.ByteLength = &changed
	encrypted, err := f.s.Models.SealExecution("requirement:"+requirement.ID, requirement.Spec)
	requireOrchestration(t, err)
	requireOrchestration(t, f.s.DB.ORM.Model(requirement).Update("encrypted_spec", encrypted).Error)
	if _, err := f.s.codeRequirement(f.s.DB.ORM, child); err == nil || err.Error() != "code_requirement_changed" {
		t.Fatal("changed requirement reused", err)
	}
}

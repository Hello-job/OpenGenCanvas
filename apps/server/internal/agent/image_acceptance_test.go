package agent

import (
	"strings"
	"testing"
)

func TestAgentImageAcceptanceDirectiveScope(t *testing.T) {
	directive := "图片：生成 2 张，尺寸 1024×1024"
	want := ImageRequirementInput{Count: 2, Width: 1024, Height: 1024}
	requirement, err := resolveImageRequirement(Input{Text: directive})
	if err != nil || requirement == nil || requirement.Spec != want {
		t.Fatal("generic image directive did not resolve to exact dimensions", requirement, err)
	}
	for _, in := range []Input{
		{Text: directive, ExternalExecution: true},
		{Text: directive, Director: &DirectorInput{}},
		{Text: "示例：" + directive},
	} {
		if requirement, err := resolveImageRequirement(in); err != nil || requirement != nil {
			t.Fatal("resolved a requirement outside the generic user directive", requirement, err)
		}
	}
	in := Input{Text: directive, ImageRequirement: &ImageRequirementInput{Count: 2, Width: 960, Height: 1024}}
	if _, err := resolveImageRequirement(in); err != ErrInvalid {
		t.Fatal("accepted conflicting image requirements", err)
	}
}

func TestAgentImageAcceptanceCompaction(t *testing.T) {
	f := newOrchestrationFixture(t)
	text := "图片：生成 2 张，尺寸 1024×1024"
	run := f.root(t, text)
	requirement, err := resolveImageRequirement(Input{Text: text})
	requireOrchestration(t, err)
	var snap snapshot
	requireOrchestration(t, f.s.Models.OpenExecution(run.ID, run.EncryptedSnapshot, &snap))
	snap.ImageRequirement, snap.RuntimeRevision = requirement, imageAcceptanceRuntime
	run.EncryptedSnapshot, err = f.s.Models.SealExecution(run.ID, snap)
	requireOrchestration(t, err)
	requireOrchestration(t, f.s.DB.ORM.Model(&run).Update("encrypted_snapshot", run.EncryptedSnapshot).Error)
	message := assistantMessage{Role: "assistant", StopReason: "stop",
		Content: []block{{Type: "text", Text: "Checking"}}}
	requireOrchestration(t, f.s.message(f.s.DB.ORM, run.ID, "assistant", raw(message), message))
	kept, err := lastAssistant(f.s.DB.ORM, run.ID)
	requireOrchestration(t, err)
	receivedCompaction(t, f.s.DB.ORM, run.ID, "image-1")
	requireOrchestration(t, f.s.saveCompaction(f.ctx, run,
		raw(map[string]any{"firstKeptMessageId": kept.ID, "summary": "Old summary says just one image at 960 pixels"})))
	stored, err := f.s.modelContext(f.ctx, run)
	requireOrchestration(t, err)
	if len(stored.IDs) != 1 || stored.IDs[0] != kept.ID {
		t.Fatal("compaction did not remove the original directive from model history")
	}
	start, err := f.s.executionStart(f.ctx, run, snap, stored.Messages, nil)
	requireOrchestration(t, err)
	if !strings.Contains(start["systemPrompt"].(string), "2 image(s), each exactly 1024 by 1024 pixels") {
		t.Fatal("compaction lost the server-frozen image requirement")
	}
	if code, err := f.s.checkImageProposal(f.s.DB.ORM, run, 0, "image", nil); err != nil ||
		code != "image_acceptance_batch_required" {
		t.Fatal("compaction loosened admission requirements", code, err)
	}
}

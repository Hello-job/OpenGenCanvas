package agent

import (
	"bytes"
	"context"
	"strings"
	"testing"

	"gorm.io/gorm"
)

// saveCompaction consumes one received model call per checkpoint.
func receivedCompaction(t *testing.T, db *gorm.DB, runID, call string) {
	t.Helper()
	if err := db.Create(&Step{RunID: runID, Kind: "model", CallID: call, Name: "context_compaction",
		InputHash: "fixture", Status: "received", Outcome: "pending", Attempt: 1, MaxAttempts: 1}).Error; err != nil {
		t.Fatal(err)
	}
}

func exerciseRecoveryContext(t *testing.T, ctx context.Context, s *Service, source Run) {
	t.Helper()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(s.message(s.DB.ORM, source.ID, "assistant", raw(map[string]any{}), raw(map[string]any{
		"role": "assistant", "content": []any{
			map[string]any{"type": "thinking", "thinking": "never-replay-private-recovery"},
			map[string]any{"type": "toolCall", "id": "never-replay-call", "name": "save_creative_draft"},
		},
	})))
	artifact := Artifact{ID: id(), SessionID: source.SessionID, RunID: source.ID,
		Title: "已完成草稿", Content: "保留本稿，后续读取"}
	must(s.DB.ORM.Create(&artifact).Error)
	must(s.DB.ORM.Model(&source).Update("status", "failed").Error)
	current := source
	current.ID, current.RootRunID, current.RequestID, current.Turn = id(), id(), id(), 2
	current.Status = "running"
	must(s.DB.ORM.Create(&current).Error)
	must(s.message(s.DB.ORM, current.ID, "user", raw(map[string]string{"text": "继续"}),
		raw(map[string]any{"role": "user", "content": "继续", "timestamp": 2})))
	for _, status := range []string{"failed", "cancelled", "interrupted", "uncertain", "blocked"} {
		must(s.DB.ORM.Model(&source).Update("status", status).Error)
		value, err := s.modelContext(ctx, current)
		must(err)
		if len(value.Messages) != 2 || !bytes.Contains(value.Messages[0], []byte(artifact.ID)) ||
			!bytes.Contains(value.Messages[0], []byte("以后这个画布")) ||
			bytes.Contains(value.Messages[0], []byte("never-replay")) {
			t.Fatal("missing recovery goal/receipt or replayed private checkpoint", status, string(raw(value)))
		}
	}
	value, err := s.modelContext(ctx, current)
	must(err)
	// A synthesized failed user message is a legal boundary, with its real ID.
	receivedCompaction(t, s.DB.ORM, current.ID, "1")
	must(s.saveCompaction(ctx, current, raw(map[string]any{
		"firstKeptMessageId": value.IDs[0], "summary": "保留历史需求与已保存草稿",
	})))
	receivedCompaction(t, s.DB.ORM, current.ID, "2")
	must(s.saveCompaction(ctx, current, raw(map[string]any{
		"firstKeptMessageId": value.IDs[1], "summary": "原需求：摄影风格，已保存草稿 " + artifact.ID,
	})))
	after, err := s.modelContext(ctx, current)
	must(err)
	if len(after.Messages) != 1 || !strings.Contains(after.Summary, artifact.ID) {
		t.Fatal("compaction lost recovery evidence", string(raw(after)))
	}
	foreign := current
	foreign.UserID = "memory-other"
	if _, err := s.modelContext(ctx, foreign); err == nil {
		t.Fatal("foreign account read a recovery summary")
	}
	var originals int64
	must(s.DB.ORM.Model(&Message{}).Where("run_id = ?", source.ID).Count(&originals).Error)
	if originals != 2 {
		t.Fatal("recovery changed original history")
	}
}

func exerciseMemoryWriteDeadline(t *testing.T, ctx context.Context, s *Service, r Run, snap snapshot) {
	t.Helper()
	expired, cancel := context.WithCancel(ctx)
	cancel()
	s.writeMemoryAfterExecution(expired, r, snap)
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return s.finishTx(tx, &r, "")
	})
	if err != nil {
		t.Fatal(err)
	}
	detail, err := s.Run(ctx, r.UserID, r.ID, false)
	if err != nil || detail.Run.Status != "succeeded" || detail.Run.ErrorCode != "" ||
		detail.Run.MemoryWrite == nil || detail.Run.MemoryWrite.Status != "failed" {
		t.Fatal("expired memory write changed business completion", detail.Run, err)
	}
}

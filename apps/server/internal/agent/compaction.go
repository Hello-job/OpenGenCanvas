package agent

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"gorm.io/gorm"
)

type Compaction struct {
	ID                 int64
	SessionID          string
	RunID              string
	FirstKeptMessageID int64
	EncryptedSummary   []byte
	CreatedAt          time.Time
}

func (Compaction) TableName() string { return "agent_compactions" }

type storedContext struct {
	Feedback string            `json:"feedback,omitempty"`
	Messages []json.RawMessage `json:"messages"`
	IDs      []int64           `json:"ids"`
	Summary  string            `json:"summary"`
}

func (s *Service) modelContext(ctx context.Context, r Run) (storedContext, error) {
	out := storedContext{Messages: []json.RawMessage{}, IDs: []int64{}}
	var session Session
	if err := s.DB.ORM.WithContext(ctx).First(&session, "id = ? AND user_id = ?",
		r.SessionID, r.UserID).Error; err != nil {
		return out, lookup(err)
	}
	var c Compaction
	e := s.DB.ORM.WithContext(ctx).Where("session_id = ? AND (run_id = ? OR run_id IN (SELECT id FROM agent_runs WHERE status = 'succeeded'))", r.SessionID, r.ID).Order("id DESC").First(&c).Error
	if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
		return out, e
	}
	if e == nil {
		if e = s.Models.OpenExecution("compaction:"+c.RunID, c.EncryptedSummary, &out.Summary); e != nil {
			return out, e
		}
	}
	var rows []contextRow
	e = contextMessages(s.DB.ORM.WithContext(ctx), r).
		Where("m.id >= ?", c.FirstKeptMessageID).Order("r.turn,m.id").Find(&rows).Error
	if e != nil {
		return out, e
	}
	size := 0
	for _, row := range rows {
		var value json.RawMessage
		if row.RunID == r.ID || row.RunStatus == "succeeded" {
			e = s.Models.OpenExecution("message:"+row.RunID, row.EncryptedPrivate, &value)
		} else {
			value, e = s.recoveryMessage(ctx, r, row.Message)
		}
		if e != nil {
			return out, e
		}
		if row.Role == "toolResult" {
			var result struct {
				ToolName string `json:"toolName"`
			}
			if json.Unmarshal(value, &result) == nil {
				value = modelMediaToolResult(result.ToolName, value)
			}
		}
		size += len(value)
		if size > 1024*1024 {
			return out, errors.New("agent_context_limit")
		}
		out.Messages = append(out.Messages, value)
		out.IDs = append(out.IDs, row.ID)
	}
	out.Feedback, e = currentHarnessFeedback(s.DB.ORM.WithContext(ctx), r)
	return out, e
}
func (s *Service) saveCompaction(ctx context.Context, r Run, body json.RawMessage) error {
	var in struct {
		FirstKeptMessageID int64  `json:"firstKeptMessageId"`
		Summary            string `json:"summary"`
	}
	if json.Unmarshal(body, &in) != nil || in.Summary == "" || len(in.Summary) > 32768 {
		return ErrInvalid
	}
	return s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		current, e := lockRun(tx, r.ID)
		if e != nil {
			return e
		}
		var step Step
		if e := tx.Where("run_id = ? AND kind = 'model' AND name = 'context_compaction' AND status = 'received'", r.ID).
			Order("id DESC").First(&step).Error; e != nil {
			return lookup(e)
		}
		var kept Message
		if e := contextMessages(tx, r).Where("m.id = ?", in.FirstKeptMessageID).First(&kept).Error; e != nil {
			return e
		}
		if kept.Role == "toolResult" || kept.Role == "tool" {
			return ErrInvalid
		}
		var old Compaction
		e = tx.Where(
			"session_id=? AND (run_id = ? OR run_id IN (SELECT id FROM agent_runs WHERE status = 'succeeded'))",
			r.SessionID,
			r.ID,
		).Order("id DESC").
			First(&old).Error
		if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		if old.FirstKeptMessageID >= in.FirstKeptMessageID {
			return ErrConflict
		}
		encrypted, e := s.Models.SealExecution("compaction:"+r.ID, in.Summary)
		if e != nil {
			return e
		}
		if e := tx.Create(
			&Compaction{
				SessionID:          r.SessionID,
				RunID:              r.ID,
				FirstKeptMessageID: in.FirstKeptMessageID,
				EncryptedSummary:   encrypted,
			},
		).Error; e != nil {
			return e
		}
		now := time.Now().UTC()
		step.Status, step.Outcome, step.FinishedAt = "completed", "success", &now
		if e := tx.Model(&step).
			Updates(
				map[string]any{"status": step.Status, "outcome": step.Outcome, "finished_at": now},
			).Error; e != nil {
			return e
		}
		return appendEvent(tx, &current, "model_finished", &step)
	})
}

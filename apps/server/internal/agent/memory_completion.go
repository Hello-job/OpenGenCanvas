package agent

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Derived from the existing operation receipt; it is not a second writable state.
type MemoryWriteStatus struct {
	Status    string `json:"status"`
	ErrorCode string `json:"errorCode,omitempty"`
}

func (s *Service) writeMemoryAfterExecution(ctx context.Context, r Run, snap snapshot) {
	if snap.Memory == nil || snap.OrchestrationVersion > 0 {
		return
	}
	if _, err := s.memoryContext(ctx, r, snap, "add"); err == nil {
		return
	}
	// A failed auxiliary write never turns completed business work into a failed
	// run. Preserve its own receipt even when the execution deadline has elapsed.
	final, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	err := s.DB.ORM.WithContext(final).Transaction(func(tx *gorm.DB) error {
		if _, err := lockRun(tx, r.ID); err != nil {
			return err
		}
		operation := memoryOperation{ID: id(), RunID: r.ID, Action: "add", Status: "failed",
			ErrorCode: "agent_memory_write_failed"}
		return tx.Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "run_id"}, {Name: "action"}},
			DoUpdates: clause.Assignments(map[string]any{
				"status": "failed", "error_code": operation.ErrorCode,
			}),
			Where: clause.Where{Exprs: []clause.Expression{
				clause.Neq{Column: "agent_memory_operations.status", Value: "completed"},
			}},
		}).Create(&operation).Error
	})
	if err != nil {
		// Never log provider errors, request contents or credentials.
		slog.Error("agent memory failure receipt unavailable", "run_id", r.ID)
	}
}

func projectMemoryWrite(tx *gorm.DB, r *Run) error {
	var operation memoryOperation
	err := tx.Where("run_id = ? AND action = 'add'", r.ID).First(&operation).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	status := operation.Status
	if status == "running" && !active(*r) {
		status = "uncertain"
	}
	r.MemoryWrite = &MemoryWriteStatus{Status: status, ErrorCode: operation.ErrorCode}
	return nil
}

package generation

import (
	"context"

	"opengencanvas.local/server/internal/models"
)

// ReceiptConnection only opens the frozen route of an archived result or a confirmed failure.
func (s *Service) ReceiptConnection(
	ctx context.Context, id string, a models.RouteAttempt,
) (models.RuntimeConnection, error) {
	var conn models.RuntimeConnection
	var task Task
	if err := s.DB.ORM.WithContext(ctx).First(&task, "id=?", id).Error; err != nil {
		return conn, err
	}
	if task.ConnectionID != a.ConnectionID || task.UpstreamTaskID != a.UpstreamRequestID ||
		task.Status != a.Status || task.RouteAttempt != a.Attempt || task.NewAPIReceipts {
		return conn, nil
	}
	var saved runtimeSnapshot
	if err := s.Models.OpenExecution(task.ID, task.EncryptedRuntime, &saved); err != nil {
		return conn, err
	}
	return saved.connection(), nil
}

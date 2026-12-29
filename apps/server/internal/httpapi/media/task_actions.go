package mediaapi

import (
	"context"
	"errors"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

type mediaActionRequest func(context.Context, string, string) (generation.MediaTaskAction, error)

func registerTaskActions(r *gin.Engine, accounts *auth.Service, s *generation.Service) {
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	r.POST("/api/v1/media-tasks/:id/cancel", csrf, authenticated, mediaActionHandler(s.RequestMediaCancel))
	r.POST("/api/v1/video-tasks/:id/recover", csrf, authenticated, mediaActionHandler(s.RequestVideoRecovery))
	r.POST("/api/v1/admin/video-task-recoveries", csrf, authenticated, adminOnly,
		batchRecoveryHandler(s.RequestAdminVideoRecovery))
	r.POST("/api/v1/media-tasks/:id/recover", csrf, authenticated, mediaActionHandler(s.RequestMediaRecovery))
	r.POST("/api/v1/admin/media-task-recoveries", csrf, authenticated, adminOnly,
		batchRecoveryHandler(s.RequestAdminMediaRecovery))

	r.GET("/api/v1/admin/media-tasks/:id/actions", authenticated, adminOnly, func(c *gin.Context) {
		rows, err := s.AdminMediaActions(c.Request.Context(), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, gin.H{"actions": rows})
	})
}

func mediaActionHandler(request mediaActionRequest) gin.HandlerFunc {
	return func(c *gin.Context) {
		actor := c.MustGet("user").(auth.User)
		action, err := request(c.Request.Context(), actor.ID, c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(202, action)
	}
}

type recoveryItem struct {
	TaskID string                      `json:"taskId"`
	Action *generation.MediaTaskAction `json:"action,omitempty"`
	Error  string                      `json:"error,omitempty"`
}

func batchRecoveryHandler(
	request func(context.Context, string, generation.VideoRecoveryInput) (generation.MediaTaskAction, error),
) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input struct {
			Items []generation.VideoRecoveryInput `json:"items"`
		}
		if !transport.BindWithLimit(c, &input, 320*1024) {
			return
		}
		if len(input.Items) == 0 || len(input.Items) > 50 {
			shared.GenerationError(c, generation.ErrInvalid)
			return
		}
		seen := make(map[string]bool, len(input.Items))
		for _, row := range input.Items {
			if row.TaskID == "" || seen[row.TaskID] {
				shared.GenerationError(c, generation.ErrInvalid)
				return
			}
			seen[row.TaskID] = true
		}
		actor := c.MustGet("user").(auth.User)
		results := make([]recoveryItem, 0, len(input.Items))
		for _, row := range input.Items {
			action, err := request(c.Request.Context(), actor.ID, row)
			result := recoveryItem{TaskID: row.TaskID}
			switch {
			case err == nil:
				result.Action = &action
			case errors.Is(err, generation.ErrNotFound), errors.Is(err, generation.ErrInvalid),
				errors.Is(err, generation.ErrConflict):
				result.Error = err.Error()
			default:
				result.Error = "generation_database_unavailable"
			}
			results = append(results, result)
		}
		c.JSON(202, gin.H{"results": results})
	}
}

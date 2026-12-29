package agentapi

import (
	"errors"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerTrials(r *gin.RouterGroup, s *agent.Service) {
	list := func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		items, err := s.Trials(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"))
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.JSON(200, items)
	}
	start := func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		var in agent.TrialInput
		if !transport.BindWithLimit(c, &in, 64<<10) {
			return
		}
		row, err := s.StartTrial(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"), in)
		if errors.Is(err, agent.ErrTrialLimit) {
			c.AbortWithStatusJSON(422, gin.H{"error": "trial_limit_exceeded", "message": "试运行报价超过本次上限"})
			return
		}
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.JSON(200, row)
	}
	r.GET("/:id", list)
	r.POST("/:id", start)
	r.GET("/draft", list)
	r.POST("/draft", start)
}

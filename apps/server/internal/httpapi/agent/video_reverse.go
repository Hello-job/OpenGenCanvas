package agentapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerVideoReverse(group *gin.RouterGroup, s *agent.Service) {
	group.Use(func(c *gin.Context) { c.Header("Cache-Control", "no-store"); c.Next() })
	group.GET("/models", func(c *gin.Context) {
		rows, available, e := s.VideoReverseModels(c.Request.Context())
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"models": rows, "available": available})
	})
	group.POST("/tasks", func(c *gin.Context) {
		var in agent.VideoReverseInput
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		result, e := s.AcceptVideoReverse(c.Request.Context(), c.MustGet("user").(auth.User).ID, in)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(202, result)
	})
	group.GET("/requests/:id", func(c *gin.Context) {
		result, e := s.GetVideoReverse(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Query("scopeId"), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, result)
	})
}

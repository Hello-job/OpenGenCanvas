package agentapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerInteractions(group *gin.RouterGroup, s *agent.Service) {
	user := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	group.GET("/interactions/:id/subject", func(c *gin.Context) {
		value, err := s.ReviewPreview(c.Request.Context(), user(c), c.Param("id"))
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.JSON(200, value)
	})
	group.POST("/interactions/:id/response", func(c *gin.Context) {
		var in agent.InteractionResponse
		if !transport.BindWithLimit(c, &in, 65536) {
			return
		}
		item, e := s.AnswerInteraction(c.Request.Context(), user(c), c.Param("id"), in)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, item)
	})
}

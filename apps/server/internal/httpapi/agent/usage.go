package agentapi

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
)

func registerUsage(group *gin.RouterGroup, s *agent.Service) {
	group.GET("/usage", func(c *gin.Context) {
		summary, err := s.Usage(c.Request.Context(), c.MustGet("user").(auth.User).ID)
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.JSON(http.StatusOK, summary)
	})
}

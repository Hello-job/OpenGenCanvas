package agentapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerMemorySettings(group *gin.RouterGroup, s *agent.Service) {
	group.GET("/memory", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		v, e := s.MemorySetting(c.Request.Context())
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, v)
	})
	group.PUT("/memory", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		var v agent.MemorySetting
		if !transport.BindWithLimit(c, &v, 8192) {
			return
		}
		result, e := s.SaveMemorySetting(c.Request.Context(), v)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, result)
	})
}

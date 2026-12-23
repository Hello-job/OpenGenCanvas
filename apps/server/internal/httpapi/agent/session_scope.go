package agentapi

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"openmera.local/server/internal/agent"
	"openmera.local/server/internal/auth"
	"openmera.local/server/internal/httpapi/shared"
)

func sessionScope(s *agent.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		path := strings.Split(strings.TrimPrefix(c.FullPath(), "/api/v1/agent/"), "/")
		if len(path) < 2 || path[1] != ":id" {
			c.Next()
			return
		}
		switch path[0] {
		case "sessions", "runs", "requests", "artifacts", "interactions", "media", "canvas-operations":
			err := s.CheckResourceScope(c.Request.Context(), c.MustGet("user").(auth.User).ID,
				path[0], c.Param("id"), c.Query("canvasId"), c.Request.Method != http.MethodGet)
			if err != nil {
				shared.AgentError(c, err)
				c.Abort()
				return
			}
		}
		c.Next()
	}
}

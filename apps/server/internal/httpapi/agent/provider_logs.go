package agentapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerProviderLogReview(api *gin.RouterGroup, s *agent.Service) {
	api.POST("/provider-log-review", func(c *gin.Context) {
		var in struct {
			IDs []string `json:"ids"`
		}
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		items, err := s.ReviewProviderLogs(c.Request.Context(), in.IDs)
		if err != nil {
			if !shared.CreditError(c, err) {
				shared.AgentError(c, err)
			}
			return
		}
		c.JSON(200, gin.H{"items": items})
	})
	api.POST("/provider-attempt-review", func(c *gin.Context) {
		var in struct {
			Items []agent.ProviderAttemptRef `json:"items"`
		}
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		items, err := s.ReviewProviderAttempts(c.Request.Context(), c.MustGet("user").(auth.User).ID, in.Items)
		if err != nil {
			if !shared.CreditError(c, err) {
				shared.AgentError(c, err)
			}
			return
		}
		c.JSON(200, gin.H{"items": items})
	})

}

package agentapi

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerRunBudgetPreference(group *gin.RouterGroup, service *agent.Service) {
	group.GET("/run-budget-preference", func(c *gin.Context) {
		preference, err := service.RunBudgetPreference(c.Request.Context(), c.MustGet("user").(auth.User).ID)
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.JSON(http.StatusOK, preference)
	})
	group.PUT("/run-budget-preference", func(c *gin.Context) {
		var in struct {
			RunLimit *string `json:"runLimit"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		if in.RunLimit == nil {
			shared.AgentError(c, agent.ErrInvalid)
			return
		}
		preference, err := service.SaveRunBudgetPreference(
			c.Request.Context(), c.MustGet("user").(auth.User).ID, *in.RunLimit,
		)
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.JSON(http.StatusOK, preference)
	})
}

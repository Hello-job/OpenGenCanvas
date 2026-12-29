package integrationsapi

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/integrations/feishu"
)

func registerSetup(api *gin.RouterGroup, s *feishu.Service) {
	api.POST("/setup", func(c *gin.Context) {
		var in struct {
			RequestID string `json:"requestId"`
			Step      string `json:"step"`
		}
		if !transport.Bind(c, &in) {
			return
		}
		session, _ := c.Cookie(transport.SessionCookie)
		view, err := s.BeginSetup(c.Request.Context(), c.MustGet("user").(auth.User).ID, session, in.RequestID, in.Step)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(http.StatusOK, view)
	})
	api.POST("/setup/:id/poll", func(c *gin.Context) {
		session, _ := c.Cookie(transport.SessionCookie)
		view, err := s.PollSetup(c.Request.Context(), c.MustGet("user").(auth.User).ID, session, c.Param("id"))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(http.StatusOK, view)
	})
	api.DELETE("/setup/:id", func(c *gin.Context) {
		session, _ := c.Cookie(transport.SessionCookie)
		if err := s.CancelSetup(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			session, c.Param("id")); err != nil {
			fail(c, err)
			return
		}
		c.Status(http.StatusNoContent)
	})
}

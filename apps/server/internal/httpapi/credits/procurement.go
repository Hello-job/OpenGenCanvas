package creditsapi

import (
	"strconv"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/credits"
)

func registerProcurement(api *gin.RouterGroup, s *credits.Service) {
	registerAudit(api, s)
	api.GET("/finance", func(c *gin.Context) {
		days, err := strconv.Atoi(c.DefaultQuery("days", "30"))
		if err != nil {
			creditFail(c, credits.ErrInvalid)
			return
		}
		report, err := s.Report(c.Request.Context(), creditActor(c),
			credits.FinanceFilter{Days: days, From: c.Query("from"), To: c.Query("to"),
				Basis: c.Query("basis"), Actor: c.Query("actor"), Model: c.Query("model"),
				Channel: c.Query("channel"), Kind: c.Query("kind"),
				Action: c.Query("action"), Group: c.Query("group")})
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, report)
	})
}

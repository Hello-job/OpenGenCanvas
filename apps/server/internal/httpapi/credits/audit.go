package creditsapi

import (
	"errors"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerAudit(api *gin.RouterGroup, s *credits.Service) {
	api.GET("/purchase-issues", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		out, err := s.PurchaseIssues(c.Request.Context(), creditActor(c), c.Query("channel"), c.Query("state"), offset)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, out)
	})
	api.GET("/sales/history", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		rows, err := s.SalesHistory(c.Request.Context(), creditActor(c), c.Query("subject"), offset)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, rows)
	})
	api.GET("/order-audit", func(c *gin.Context) {
		out, err := s.OrderAudit(c.Request.Context(), creditActor(c), c.Query("order"))
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, out)
	})
	api.POST("/supplier-statement", func(c *gin.Context) {
		var in credits.StatementInput
		if !transport.BindWithLimit(c, &in, 524288) {
			return
		}
		out, err := s.SupplierStatement(c.Request.Context(), creditActor(c), in)
		var line *credits.StatementError
		if errors.As(err, &line) {
			status, code := 400, "statement_invalid"
			if errors.Is(err, credits.ErrConflict) {
				status, code = 409, "statement_conflict"
			}
			c.JSON(status, gin.H{"error": code, "statementRow": line.Row})
			return
		}
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, out)
	})
}

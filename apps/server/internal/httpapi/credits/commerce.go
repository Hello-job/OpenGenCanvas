package creditsapi

import (
	"errors"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func commerceResult(c *gin.Context, out any, err error) {
	if errors.Is(err, credits.ErrPayment) {
		c.JSON(502, gin.H{"error": "payment_unconfirmed"})
		return
	}
	if err != nil {
		creditFail(c, err)
		return
	}
	if out == nil {
		c.Status(204)
		return
	}
	c.JSON(200, out)
}

func registerCommerce(r *gin.Engine, api, admin *gin.RouterGroup, s *credits.Service, origin string) {
	r.POST("/api/v1/payments/notify/:orderId", func(c *gin.Context) {
		b, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20))
		if err != nil {
			c.Status(400)
			return
		}
		channel, err := s.Notify(c.Request.Context(), c.Param("orderId"), c.Request.Header, b)
		if err != nil {
			c.Status(400)
			return
		}
		if channel == "alipay" {
			c.String(200, "success")
			return
		}
		c.Status(204)
	})
	shop := api.Group("/scopes/:scopeId/commerce")
	shop.GET("", func(c *gin.Context) {
		v, e := s.Storefront(c.Request.Context(), creditActor(c), c.Param("scopeId"))
		commerceResult(c, v, e)
	})
	api.POST("/credits/checkin", func(c *gin.Context) {
		commerceResult(c, nil, s.Checkin(c.Request.Context(),
			creditActor(c)))
	})
	shop.POST("/redeem", func(c *gin.Context) {
		var in struct {
			Code string `json:"code"`
		}
		if transport.Bind(c, &in) {
			receipt, e := s.Redeem(c.Request.Context(), creditActor(c), c.Param("scopeId"), in.Code)
			if c.Query("receipt") == "1" {
				commerceResult(c, receipt, e)
			} else {
				commerceResult(c, nil, e)
			}
		}
	})
	shop.POST("/orders", func(c *gin.Context) {
		var in credits.OrderInput
		if !transport.Bind(c, &in) {
			return
		}
		v, e := s.CreateOrder(c.Request.Context(), creditActor(c), c.Param("scopeId"), in)
		commerceResult(c, v, e)
	})
	shop.POST("/orders/:orderId/checkout", func(c *gin.Context) {
		v, e := s.Checkout(c.Request.Context(), creditActor(c), c.Param("scopeId"), c.Param("orderId"), origin)
		commerceResult(c, v, e)
	})
	manage := admin.Group("/commerce")
	registerCommerceAdmin(manage, s)
	for group, isAdmin := range map[*gin.RouterGroup]bool{shop: false, manage: true} {
		group.GET("/orders", func(c *gin.Context) {
			offset, ok := creditOffset(c)
			if !ok {
				return
			}
			v, e := s.Orders(c.Request.Context(), creditActor(c), c.Param("scopeId"), isAdmin, offset,
				c.Query("filter"))
			commerceResult(c, v, e)
		})
		group.POST("/orders/:orderId/close", func(c *gin.Context) {
			e := s.CloseCheckout(c.Request.Context(), creditActor(c), c.Param("scopeId"), c.Param("orderId"), isAdmin)
			commerceResult(c, nil, e)
		})
		group.POST("/orders/:orderId/query", func(c *gin.Context) {
			e := s.QueryOrder(c.Request.Context(), creditActor(c), c.Param("scopeId"), c.Param("orderId"), isAdmin)
			commerceResult(c, nil, e)
		})
	}
}

func registerCommerceAdmin(g *gin.RouterGroup, s *credits.Service) {
	registerCommerceRecovery(g, s)
	g.GET("", func(c *gin.Context) {
		v, e := s.Commerce(c.Request.Context(),
			creditActor(c))
		commerceResult(c, v, e)
	})
	g.PUT("", func(c *gin.Context) {
		var in credits.CommerceInput
		if !transport.BindWithLimit(c, &in, 128<<10) {
			return
		}
		v, e := s.SaveCommerce(c.Request.Context(), creditActor(c), in)
		commerceResult(c, v, e)
	})
	g.POST("/orders/:orderId/refund", func(c *gin.Context) {
		var in credits.RefundInput
		if transport.Bind(c, &in) {
			commerceResult(c, nil, s.Refund(c.Request.Context(), creditActor(c), c.Param("orderId"), in))
		}
	})
	g.GET("/codes", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		v, e := s.Codes(c.Request.Context(), creditActor(c), offset, c.Query("batch"), c.Query("status"))
		commerceResult(c, v, e)
	})
	g.POST("/codes", func(c *gin.Context) {
		var in credits.CodeIssue
		if !transport.Bind(c, &in) {
			return
		}
		v, e := s.IssueCodes(c.Request.Context(), creditActor(c), in)
		commerceResult(c, v, e)
	})
	g.POST("/codes/:codeId/disable", func(c *gin.Context) {
		commerceResult(c, nil, s.DisableCode(c.Request.Context(), creditActor(c), c.Param("codeId")))
	})
	g.GET("/reports", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		v, e := s.Reports(c.Request.Context(), creditActor(c), offset)
		commerceResult(c, v, e)
	})
	g.POST("/reports", func(c *gin.Context) {
		var in struct {
			Day string `json:"day"`
		}
		if transport.Bind(c, &in) {
			commerceResult(c, nil, s.ReconcileDay(c.Request.Context(), creditActor(c), in.Day))
		}
	})
}

func registerCommerceRecovery(g *gin.RouterGroup, s *credits.Service) {
	g.GET("/batches", func(c *gin.Context) {
		offset, ok := creditOffset(c)
		if !ok {
			return
		}
		v, e := s.Batches(c.Request.Context(), creditActor(c), offset)
		commerceResult(c, v, e)
	})
	g.POST("/batches/:batchId/disable", func(c *gin.Context) {
		commerceResult(c, nil, s.DisableBatch(c.Request.Context(), creditActor(c), c.Param("batchId")))
	})
	g.GET("/orders/:orderId/history", func(c *gin.Context) {
		v, e := s.PaymentHistory(c.Request.Context(), creditActor(c), c.Param("orderId"))
		commerceResult(c, v, e)
	})
	g.POST("/orders/:orderId/recover", func(c *gin.Context) {
		var in credits.RefundRecovery
		if transport.Bind(c, &in) {
			commerceResult(c, nil, s.RecoverRefund(c.Request.Context(), creditActor(c), c.Param("orderId"), in))
		}
	})
	g.POST("/reports/:reportId/notes", func(c *gin.Context) {
		var in credits.ReportNote
		if transport.Bind(c, &in) {
			commerceResult(c, nil, s.NoteReport(c.Request.Context(), creditActor(c), c.Param("reportId"), in))
		}
	})
	g.GET("/export", func(c *gin.Context) {
		v, e := s.ExportCommerce(c.Request.Context(), creditActor(c), c.Query("kind"), c.Query("filter"))
		c.Header("Cache-Control", "no-store")
		commerceResult(c, v, e)
	})
}

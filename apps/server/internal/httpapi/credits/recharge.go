package creditsapi

import (
	"fmt"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func RegisterCheckout(r *gin.Engine, accounts *auth.Service, checkout *credits.TestCheckout) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts)
	api := r.Group("/api/v1", csrf, authenticated)
	api.GET("/test-recharge-product", func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		if checkout == nil {
			c.JSON(200, gin.H{"product": nil})
			return
		}
		c.JSON(200, gin.H{"product": gin.H{
			"amountFen":    credits.TestRechargeFen,
			"creditsMinor": fmt.Sprint(credits.TestRechargeMinor),
		}})
	})
	if checkout == nil {
		return
	}
	orders := api.Group("/scopes/:scopeId/recharge-orders")
	orders.POST("", func(c *gin.Context) {
		var in struct {
			RequestID string `json:"requestId"`
		}
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		order, err := checkout.Create(c.Request.Context(), creditActor(c), c.Param("scopeId"), in.RequestID)
		writeRecharge(c, order, err)
	})
	orders.POST("/:orderId/confirm-test", func(c *gin.Context) {
		order, err := checkout.Confirm(c.Request.Context(), creditActor(c), c.Param("scopeId"), c.Param("orderId"))
		writeRecharge(c, order, err)
	})
}

func writeRecharge(c *gin.Context, order credits.RechargeOrder, err error) {
	if err != nil {
		creditFail(c, err)
		return
	}
	c.JSON(200, order)
}

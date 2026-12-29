package creditsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerProviderPrices(api *gin.RouterGroup, s *credits.Service) {
	api.GET("/pricing-policy", func(c *gin.Context) {
		out, err := s.PricingPolicy(c.Request.Context(), creditActor(c))
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, out)
	})
	api.POST("/pricing-policy/preview", policyAction(s, false))
	api.PUT("/pricing-policy", policyAction(s, true))
	api.POST("/connection-prices/:id/preview", connectionPrices(s, false))
	api.PUT("/connection-prices/:id", connectionPrices(s, true))
}

func policyAction(s *credits.Service, publish bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in credits.PolicyUpdate
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		out, err := s.UpdatePricingPolicy(c.Request.Context(), creditActor(c), in, publish)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, out)
	}
}

func connectionPrices(s *credits.Service, publish bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in credits.ConnectionPricePlan
		if !transport.BindWithLimit(c, &in, 262144) {
			return
		}
		out, err := s.RepriceConnection(c.Request.Context(), creditActor(c), c.Param("id"), in, publish)
		if err != nil {
			creditFail(c, err)
			return
		}
		c.JSON(200, out)
	}
}

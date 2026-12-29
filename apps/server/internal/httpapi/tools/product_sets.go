package toolsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerProductSets(r *gin.Engine, csrf, authenticated gin.HandlerFunc, s *generation.Service) {
	r.GET("/api/v1/tools/product-set/history", authenticated, func(c *gin.Context) {
		page, err := s.ProductHistory(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			generation.ImageToolQuery{ScopeID: c.Query("scopeId"), Cursor: c.Query("cursor"),
				Status: c.Query("status"), Search: c.Query("search"),
				ProductTool: c.Query("productTool"), Legacy: c.Query("legacy") == "true"})
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, page)
	})
	r.GET("/api/v1/tools/product-set/history/:id", authenticated, func(c *gin.Context) {
		batch, err := s.ProductHistoryItem(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Query("scopeId"), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, batch)
	})
	r.POST("/api/v1/tools/product-set/plan", csrf, authenticated, func(c *gin.Context) {
		var in generation.ProductSetPlanInput
		if !transport.BindWithLimit(c, &in, 32*1024) {
			return
		}
		plan, err := generation.PlanProductSet(in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, plan)
	})
}

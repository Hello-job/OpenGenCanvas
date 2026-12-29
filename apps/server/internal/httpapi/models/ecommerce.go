package modelsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/storefront"
)

func registerEcommerce(r *gin.Engine, accounts *auth.Service, s *storefront.Service) {
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	r.GET("/api/v1/tools/ecommerce/configuration", authenticated, func(c *gin.Context) {
		tools, err := s.EcommercePublic(c.Request.Context())
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, gin.H{"tools": tools})
	})
	admin := r.Group("/api/v1/admin/ecommerce-tools", csrf, authenticated, adminOnly)
	admin.GET("", func(c *gin.Context) {
		page, err := s.EcommerceAdmin(c.Request.Context(), c.MustGet("user").(auth.User).ID)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, page)
	})
	admin.PUT("/:tool", func(c *gin.Context) {
		var in storefront.EcommerceConfigInput
		if !transport.BindWithLimit(c, &in, 32768) {
			return
		}
		row, err := s.SaveEcommerce(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("tool"), in)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, row)
	})
}

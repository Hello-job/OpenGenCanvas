package shared

import (
	"strings"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/sales"
	"opengencanvas.local/server/internal/storefront"
)

func AccountMiddleware(s *auth.Service, contentTypes ...string) (gin.HandlerFunc, gin.HandlerFunc, gin.HandlerFunc) {
	return transport.AccountMiddleware(s, catalogAccess, contentTypes...)
}

func catalogAccess(c *gin.Context, actor string) {
	ctx := sales.WithActor(c.Request.Context(), actor)
	if actor != "" && c.Request.Method == "GET" {
		ctx = storefront.WithCatalogPrices(ctx, credits.CatalogPrices)
		if path := c.FullPath(); !strings.Contains(path, "/admin/") &&
			(strings.HasSuffix(path, "/models") || strings.HasSuffix(path, "/media-models")) {
			ctx = models.WithPublicAvailability(ctx)
		}
	}
	c.Request = c.Request.WithContext(ctx)
}

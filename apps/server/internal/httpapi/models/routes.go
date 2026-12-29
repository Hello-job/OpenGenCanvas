package modelsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

func Register(r *gin.Engine, accounts *auth.Service, s *storefront.Service, stores ...*storage.Store) {
	registerEcommerce(r, accounts, s)
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	admin := r.Group("/api/v1/admin", csrf, authenticated, adminOnly)
	registerTransfer(admin, s)
	registerLogical(admin, s)
	registerConnectionDeletion(admin, s)
	registerArchives(admin, s)
	registerCallLogs(admin, s, stores)
	r.GET("/api/v1/models", authenticated, func(c *gin.Context) {
		rows, e := s.Public(c.Request.Context())
		if e != nil {
			shared.ModelError(c, e)
			return
		}
		c.JSON(200, gin.H{"models": rows})
	})
}

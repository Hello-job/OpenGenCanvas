package modelsapi

import (
	"errors"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/relay"
)

// Registration belongs to the application, not the standalone gateway.
func RegisterRelays(r *gin.Engine, accounts *auth.Service, service *relay.Service) {
	csrf, authenticated, adminOnly := transport.AccountMiddleware(accounts, nil)
	api := r.Group("/api/v1/admin/relay-plugins", csrf, authenticated, adminOnly)
	api.GET("", func(c *gin.Context) {
		out, err := service.Catalog(c.Request.Context(), c.MustGet("user").(auth.User).ID)
		relayResponse(c, out, err)
	})
	api.POST("/:id/install", func(c *gin.Context) {
		var in relay.Input
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		out, err := service.Install(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"), in)
		relayResponse(c, out, err)
	})
}

func relayResponse(c *gin.Context, out any, err error) {
	c.Header("Cache-Control", "no-store")
	switch {
	case err == nil:
		c.JSON(200, out)
	case errors.Is(err, auth.ErrForbidden):
		transport.Fail(c, err)
	case errors.Is(err, relay.ErrDuplicate), errors.Is(err, relay.ErrChanged):
		c.AbortWithStatusJSON(409, gin.H{"error": err.Error()})
	case errors.Is(err, relay.ErrCredential), errors.Is(err, relay.ErrNoMatch):
		c.AbortWithStatusJSON(422, gin.H{"error": err.Error()})
	case errors.Is(err, relay.ErrDirectory):
		c.AbortWithStatusJSON(502, gin.H{"error": err.Error()})
	default:
		transport.ModelError(c, err)
	}
}

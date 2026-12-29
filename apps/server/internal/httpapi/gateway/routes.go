package gatewayapi

import (
	"context"
	"errors"
	"strconv"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/models"
)

func Register(r *gin.Engine, accounts *auth.Service, directory *models.Directory, upstream *apimart.Client) {
	csrf, authenticated, adminOnly := transport.AccountMiddleware(accounts, nil)
	admin := r.Group("/api/v1/admin", csrf, authenticated, adminOnly)
	registerChannelDirectory(admin.Group("/connections"), directory, upstream)
	api := admin.Group("/gateway")
	service := &gateway.Service{Models: directory, APIMart: upstream}
	registerProviderCatalog(api, service)
	registerGatewayCosts(api, service)
}

func actor(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
func fail(c *gin.Context, err error) {
	var status int
	switch {
	case errors.Is(err, auth.ErrForbidden):
		status = 403
	case errors.Is(err, gateway.ErrProgram):
		status = 400
	case errors.Is(err, gateway.ErrProviderCheck):
		status = 422
	case errors.Is(err, gateway.ErrSupplierUnavailable):
		status = 502
	default:
		transport.ModelError(c, err)
		return
	}
	c.AbortWithStatusJSON(status, gin.H{"error": err.Error()})
}
func catalogAction[I, O any](
	limit int64, work func(context.Context, string, models.AdminScope, string, I) (O, error),
) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in I
		if !transport.BindWithLimit(c, &in, limit) {
			return
		}
		out, err := work(
			c.Request.Context(), actor(c), models.AdminScope(c.Param("scope")), c.Param("preset"), in,
		)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, out)
	}
}

func registerProviderCatalog(api *gin.RouterGroup, s *gateway.Service) {
	catalog := api.Group("/provider-catalog/:scope")
	catalog.GET("", func(c *gin.Context) {
		rows, err := s.ProviderCatalog(c.Request.Context(), actor(c), models.AdminScope(c.Param("scope")))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"providers": rows})
	})
	catalog.POST("/:preset/verify", catalogAction(8192, s.VerifyCatalogKey))
	catalog.POST("/:preset/quote", catalogAction(8192, s.CatalogQuote))

	catalog.POST("/:preset/install", catalogAction(262144, s.InstallCatalog))
}
func registerGatewayCosts(api *gin.RouterGroup, s *gateway.Service) {
	api.GET("/catalog", func(c *gin.Context) {
		items, err := s.GatewayCatalog(c.Request.Context(), actor(c))
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"items": items})
	})
	api.GET("/procurement/:modelId", func(c *gin.Context) {
		version, err := strconv.ParseInt(c.Query("version"), 10, 64)
		if err != nil {
			fail(c, models.ErrInvalid)
			return
		}
		row, err := s.ReadProcurement(c.Request.Context(), actor(c), c.Param("modelId"), version)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, row)
	})
	api.PUT("/procurement/:modelId", func(c *gin.Context) {
		var in gateway.ProcurementInput
		if !transport.BindWithLimit(c, &in, 262144) {
			return
		}
		row, err := s.PublishProcurement(c.Request.Context(), actor(c), c.Param("modelId"), in)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, row)
	})
}

package integrationsapi

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/integrations/feishu"
)

func registerPreferences(api *gin.RouterGroup, service *feishu.Service) {
	api.GET("/permissions/catalog", func(c *gin.Context) { c.JSON(http.StatusOK, feishu.Catalog()) })
	api.PUT("/permissions", func(c *gin.Context) {
		var input struct {
			Version        *int64   `json:"version"`
			CatalogVersion string   `json:"catalogVersion"`
			UserScopes     []string `json:"userScopes"`
			TenantScopes   []string `json:"tenantScopes"`
		}
		if !transport.BindWithLimit(c, &input, 512*1024) {
			return
		}
		if input.Version == nil {
			fail(c, feishu.ErrInvalid)
			return
		}
		session, _ := c.Cookie(transport.SessionCookie)
		status, err := service.SavePermissions(c.Request.Context(), c.MustGet("user").(auth.User).ID, session,
			feishu.PermissionSelection{Version: *input.Version, CatalogVersion: input.CatalogVersion,
				UserScopes: input.UserScopes, TenantScopes: input.TenantScopes})
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(http.StatusOK, status)
	})
	api.PUT("/capabilities", func(c *gin.Context) {
		var input struct {
			Version              *int64   `json:"version"`
			SelectedCapabilities []string `json:"selectedCapabilities"`
		}
		if !transport.Bind(c, &input) {
			return
		}
		if input.Version == nil {
			fail(c, feishu.ErrInvalid)
			return
		}
		session, _ := c.Cookie(transport.SessionCookie)
		status, err := service.SaveCapabilities(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			session, *input.Version, input.SelectedCapabilities)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(http.StatusOK, status)
	})
}

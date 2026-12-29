package pluginsapi

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/plugins"
)

func Register(router *gin.Engine, accounts *auth.Service, service *plugins.Service) {
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	api := router.Group("/api/v1/plugins", csrf, authenticated)
	api.Use(func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		user := c.MustGet("user").(auth.User).ID
		if err := accounts.Limit(c.Request.Context(), "plugins:"+user, 60, time.Minute); err != nil {
			transport.Fail(c, err)
			return
		}
	})
	api.GET("", func(c *gin.Context) {
		rows, err := service.Catalog(c.Request.Context(), c.MustGet("user").(auth.User).ID)
		if err != nil {
			shared.PluginError(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"plugins": rows})
	})
	api.GET("/:id", func(c *gin.Context) {
		row, err := service.Get(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"))
		if err != nil {
			shared.PluginError(c, err)
			return
		}
		c.JSON(http.StatusOK, row)
	})
	api.PUT("/:id", func(c *gin.Context) {
		var in struct {
			Version *int64   `json:"version"`
			Enabled *bool    `json:"enabled"`
			Tools   []string `json:"tools"`
		}
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		if in.Version == nil || in.Enabled == nil || in.Tools == nil {
			shared.PluginError(c, plugins.ErrInvalid)
			return
		}
		row, err := service.Save(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Param("id"), *in.Version, *in.Enabled, in.Tools)
		if err != nil {
			shared.PluginError(c, err)
			return
		}
		c.JSON(http.StatusOK, row)
	})
	api.DELETE("/:id", func(c *gin.Context) {
		var in struct {
			Version *int64 `json:"version"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		if in.Version == nil {
			shared.PluginError(c, plugins.ErrInvalid)
			return
		}
		err := service.Remove(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"), *in.Version)
		if err != nil {
			shared.PluginError(c, err)
			return
		}
		c.Status(http.StatusNoContent)
	})
	api.POST("/:id/test", func(c *gin.Context) {
		if err := service.Test(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id")); err != nil {
			shared.PluginError(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "connected"})
	})
	admin := router.Group("/api/v1/admin/plugins", csrf, authenticated, adminOnly)
	registerAdmin(admin, service)
}

func registerAdmin(admin *gin.RouterGroup, service *plugins.Service) {
	admin.PUT("/:id", func(c *gin.Context) {
		var in struct {
			Version *int64 `json:"version"`
			Enabled *bool  `json:"enabled"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		if in.Version == nil || in.Enabled == nil {
			shared.PluginError(c, plugins.ErrInvalid)
			return
		}
		row, err := service.Configure(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Param("id"), *in.Version, *in.Enabled)
		if err != nil {
			shared.PluginError(c, err)
			return
		}
		c.JSON(http.StatusOK, row)
	})
}

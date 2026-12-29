package gatewayapi

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/models"
)

func registerChannelDirectory(channels *gin.RouterGroup, service *models.Directory, upstream *apimart.Client) {
	channels.POST("/:id/tasks/:plugin/estimate", func(c *gin.Context) {
		conn, err := service.RuntimeConnection(c.Request.Context(), c.Param("id"))
		if err != nil {
			transport.ModelError(c, err)
			return
		}
		client, err := service.Deployment.Bound(conn.BaseURL, conn.APIKey, conn.Headers)
		if err != nil {
			transport.ModelError(c, models.ErrInvalid)
			return
		}
		estimateTask(c, client)
	})
	channels.POST("/:id/discover", func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		ctx, cancel := context.WithTimeout(c.Request.Context(), 12*time.Second)
		defer cancel()
		conn, err := service.RuntimeConnection(ctx, c.Param("id"))
		if err != nil {
			transport.ModelError(c, err)
			return
		}
		protocol := c.Query("protocol")
		if protocol == "" {
			protocol = "openai"
			if conn.Provider == "gemini" {
				protocol = "gemini"
			}
		}
		if !validDirectoryProtocol(conn.Provider, protocol) {
			transport.ModelError(c, models.ErrInvalid)
			return
		}
		gemini := protocol == "gemini"
		if gemini && service.Deployment.IsPrivateTarget(conn.BaseURL) {
			transport.ModelError(c, models.ErrInvalid)
			return
		}
		client := *upstream
		client.Deployment = service.Deployment
		rows, err := client.ModelDirectory(ctx, conn, gemini, true)
		if err != nil {
			c.JSON(502, gin.H{"error": "channel_directory_unavailable"})
			return
		}
		ids := make([]string, len(rows))
		for i, row := range rows {
			ids[i] = row.ID
		}
		c.JSON(200, gin.H{"models": ids, "items": rows})
	})
}

func validDirectoryProtocol(provider, protocol string) bool {
	switch protocol {
	case "openai":
		return provider == "openai-compatible" || provider == "apimart"
	case "gemini":
		return provider == "openai-compatible" || provider == "gemini"
	default:
		return false
	}
}

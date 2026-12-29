package modelsapi

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/storefront"
)

func registerConnectionDeletion(admin *gin.RouterGroup, service *storefront.Service) {
	admin.GET("/connections/:id/delete-preview", func(c *gin.Context) {
		out, err := service.PreviewConnectionDeletion(c.Request.Context(), c.Param("id"))
		c.Header("Cache-Control", "private, no-store")
		callJSON(c, out, err)
	})
	admin.DELETE("/connections/:id", func(c *gin.Context) {
		var in struct {
			Preview string `json:"preview"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		if err := service.DeleteConnection(c.Request.Context(), c.Param("id"), in.Preview); err != nil {
			shared.ModelError(c, err)
			return
		}
		c.Status(http.StatusNoContent)
	})
}

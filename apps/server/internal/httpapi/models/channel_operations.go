package modelsapi

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/storefront"
)

func registerArchives(admin *gin.RouterGroup, s *storefront.Service) {
	admin.POST("/models/bulk-archive", func(c *gin.Context) {
		var in struct {
			Items []storefront.BatchArchiveItem `json:"items"`
		}
		if transport.BindWithLimit(c, &in, 128*1024) {
			if err := s.ArchiveModels(c.Request.Context(), in.Items); err != nil {
				shared.ModelError(c, err)
				return
			}
			c.Status(http.StatusNoContent)
		}
	})
	admin.DELETE("/models/:id", func(c *gin.Context) {
		var input struct {
			Version int64 `json:"version"`
		}
		if !transport.BindWithLimit(c, &input, 1024) {
			return
		}
		if err := s.ArchiveModel(c.Request.Context(), c.Param("id"), input.Version); err != nil {
			shared.ModelError(c, err)
			return
		}
		c.Status(204)
	})
}

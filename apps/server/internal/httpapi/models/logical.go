package modelsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/storefront"
)

func registerLogical(admin *gin.RouterGroup, s *storefront.Service) {
	admin.GET("/route-health", func(c *gin.Context) {
		rows, err := s.RouteHealth(c.Request.Context())
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, rows)
	})
	group := admin.Group("/logical-models")
	group.GET("", func(c *gin.Context) {
		rows, err := s.AdminLogicalModels(c.Request.Context())
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, gin.H{"models": rows})
	})
	save := func(c *gin.Context) {
		var input storefront.LogicalInput
		if !transport.BindWithLimit(c, &input, 65536) {
			return
		}
		row, err := s.SaveLogical(c.Request.Context(), c.Param("id"), input)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, row)
	}
	group.POST("", save)
	group.PUT("/:id", save)
	group.POST("/:id/pause", func(c *gin.Context) {
		var input struct {
			Version int64 `json:"version"`
		}
		if !transport.BindWithLimit(c, &input, 1024) {
			return
		}
		row, err := s.PauseLogical(c.Request.Context(), c.Param("id"), input.Version)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, row)
	})
	group.DELETE("/:id", func(c *gin.Context) {
		var input struct {
			Version int64 `json:"version"`
		}
		if !transport.BindWithLimit(c, &input, 1024) {
			return
		}
		if err := s.ArchiveLogical(c.Request.Context(), c.Param("id"), input.Version); err != nil {
			shared.ModelError(c, err)
			return
		}
		c.Status(204)
	})
	group.POST("/:id/simulate", func(c *gin.Context) {
		var input credits.RouteSample
		if !transport.BindWithLimit(c, &input, 65536) {
			return
		}
		rows, err := credits.SimulateRoutes(c.Request.Context(), s, c.Param("id"), input)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, gin.H{"routes": rows})
	})
}

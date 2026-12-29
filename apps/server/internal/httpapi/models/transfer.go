package modelsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/storefront"
)

func registerTransfer(admin *gin.RouterGroup, s *storefront.Service) {
	admin.GET("/credits/channel-archive/history", func(c *gin.Context) {
		data, err := credits.ListArchives(c.Request.Context(), s, c.MustGet("user").(auth.User).ID, c.Query("before"))
		archiveResponse(c, data, err)
	})
	admin.POST("/credits/channel-archive/:id/restore", func(c *gin.Context) {
		data, err := credits.RestoreArchive(c.Request.Context(), s, c.MustGet("user").(auth.User).ID, c.Param("id"))
		archiveResponse(c, data, err)
	})
	admin.POST("/credits/channel-archive/export", func(c *gin.Context) {
		var in struct {
			IDs            []string `json:"ids"`
			IncludePricing bool     `json:"includePricing"`
		}
		if !transport.Bind(c, &in) {
			return
		}
		data, err := credits.ExportArchive(c.Request.Context(), s,
			c.MustGet("user").(auth.User).ID, in.IDs, in.IncludePricing)
		archiveResponse(c, data, err)
	})
	admin.POST("/credits/channel-archive/import", func(c *gin.Context) {
		var in credits.ArchiveImport
		if !transport.BindWithLimit(c, &in, 2<<20) {
			return
		}
		data, err := credits.ImportArchive(c.Request.Context(), s, c.MustGet("user").(auth.User).ID, in)
		archiveResponse(c, data, err)
	})
	admin.GET("/connections/:id/export", func(c *gin.Context) {
		b, err := s.ExportChannel(c.Request.Context(), c.Param("id"))
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.Header("Cache-Control", "no-store")
		c.JSON(200, gin.H{"bundle": b, "hash": b.Hash()})
	})
	admin.POST("/channel-transfer", func(c *gin.Context) {
		var in storefront.TransferInput
		if !transport.BindWithLimit(c, &in, 2<<20) {
			return
		}
		out, err := s.TransferChannel(c.Request.Context(), in, credits.CopyPricing(s, c.MustGet("user").(auth.User).ID))
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, out)
	})
}

func archiveResponse(c *gin.Context, data any, err error) {
	c.Header("Cache-Control", "no-store")
	if err != nil {
		if !shared.CreditError(c, err) {
			shared.ModelError(c, err)
		}
		return
	}
	c.JSON(200, data)
}

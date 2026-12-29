package toolsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerImageStyles(r *gin.Engine, csrf, authenticated gin.HandlerFunc, s *generation.Service) {
	r.GET("/api/v1/tools/image-generator/styles", authenticated, func(c *gin.Context) {
		c.JSON(200, gin.H{"styles": generation.ImageStyles()})
	})
	r.GET("/api/v1/tools/image-generator/style-library", authenticated, func(c *gin.Context) {
		entries, err := s.ImageStyleLibrary(c.Request.Context(), c.MustGet("user").(auth.User).ID)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, gin.H{"entries": entries})
	})
	r.PUT("/api/v1/tools/image-generator/style-library/:id", csrf, authenticated, func(c *gin.Context) {
		var in struct {
			Action string `json:"action"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		userID := c.MustGet("user").(auth.User).ID
		if err := s.UpdateImageStyleLibrary(c.Request.Context(), userID, c.Param("id"), in.Action); err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.Status(204)
	})
}

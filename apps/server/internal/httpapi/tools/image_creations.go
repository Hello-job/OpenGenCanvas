package toolsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerImageCreations(r *gin.Engine, csrf, authenticated gin.HandlerFunc, s *generation.Service) {
	base := "/api/v1/tools/image-generator"
	user := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	r.GET(base+"/templates", authenticated, func(c *gin.Context) {
		out, err := s.ImageTemplates(c.Request.Context())
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, gin.H{"templates": out})
	})
	r.GET(base+"/creations", authenticated, func(c *gin.Context) {
		out, err := s.ImageCreations(c.Request.Context(), user(c), generation.ImageToolQuery{
			ScopeID: c.Query("scopeId"), Search: c.Query("search"), Cursor: c.Query("cursor"),
			StudioProjectID: c.Query("studioProjectId"),
			ProductTool:     c.Query("productTool"), DedicatedTool: c.Query("dedicatedTool"),
		})
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	})
	r.GET(base+"/creations/:id", authenticated, func(c *gin.Context) {
		out, err := s.ImageCreation(c.Request.Context(), user(c), c.Query("scopeId"), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	})
	r.PATCH(base+"/creations/:id", csrf, authenticated, func(c *gin.Context) {
		var in generation.ImageCreationUpdate
		if !transport.BindWithLimit(c, &in, 4096) {
			return
		}
		out, err := s.UpdateImageCreation(c.Request.Context(), user(c), c.Param("id"), in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	})
	r.GET(base+"/draft", authenticated, func(c *gin.Context) {
		out, err := s.ImageDraft(c.Request.Context(), user(c), c.Query("scopeId"), c.Query("context"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	})
	r.PUT(base+"/draft", csrf, authenticated, func(c *gin.Context) {
		var in generation.ImageCreationDraftInput
		if !transport.BindWithLimit(c, &in, 128*1024) {
			return
		}
		out, err := s.SaveImageDraft(c.Request.Context(), user(c), in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, out)
	})
}

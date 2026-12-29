package toolsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerVideos(r *gin.Engine, csrf, authenticated gin.HandlerFunc, s *generation.Service) {
	const base = "/api/v1/tools/video-generator"
	r.POST(base+"/tasks", csrf, authenticated, func(c *gin.Context) {
		var in generation.VideoToolInput
		if !transport.BindWithLimit(c, &in, 128*1024) {
			return
		}
		task, err := s.CreateToolVideo(c.Request.Context(), c.MustGet("user").(auth.User).ID, in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, task)
	})
	r.GET(base+"/tasks", authenticated, func(c *gin.Context) {
		page, err := s.ToolVideos(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			generation.ImageToolQuery{ScopeID: c.Query("scopeId"), Cursor: c.Query("cursor"),
				Status: c.Query("status"), Search: c.Query("search")})
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, page)
	})
	registerVideoReads(r, authenticated, s)
}

func registerVideoReads(r *gin.Engine, authenticated gin.HandlerFunc, s *generation.Service) {
	const base = "/api/v1/tools/video-generator"
	r.GET(base+"/requests/:id", authenticated, func(c *gin.Context) {
		task, err := s.ToolVideoRequest(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Query("scopeId"), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, task)
	})
	r.GET(base+"/tasks/:id", authenticated, func(c *gin.Context) {
		task, err := s.ToolVideo(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Query("scopeId"), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, task)
	})
	r.GET(base+"/tasks/:id/input", authenticated, func(c *gin.Context) {
		input, err := s.ToolVideoInput(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Query("scopeId"), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, input)
	})
}

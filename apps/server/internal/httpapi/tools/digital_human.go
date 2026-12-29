package toolsapi

import (
	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/models"
)

func registerDigitalHuman(r *gin.Engine, csrf, authenticated gin.HandlerFunc, s *generation.Service) {
	const base = "/api/v1/tools/digital-human"
	r.GET(base+"/options", authenticated, func(c *gin.Context) {
		rows, err := s.Models.DigitalHumanModels(c.Request.Context())
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, gin.H{"models": rows, "voices": models.DigitalHumanVoices()})
	})
	r.POST(base+"/tasks", csrf, authenticated, func(c *gin.Context) {
		var in generation.DigitalHumanInput
		if !transport.BindWithLimit(c, &in, 128*1024) {
			return
		}
		task, err := s.CreateDigitalHuman(c.Request.Context(), c.MustGet("user").(auth.User).ID, in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, task)
	})
	r.GET(base+"/tasks", authenticated, func(c *gin.Context) {
		query := generation.ImageToolQuery{ScopeID: c.Query("scopeId"), Cursor: c.Query("cursor")}
		page, err := s.DigitalHumanTasks(c.Request.Context(), c.MustGet("user").(auth.User).ID, query)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, page)
	})
	read := func(byRequest bool) gin.HandlerFunc {
		return func(c *gin.Context) {
			actor := c.MustGet("user").(auth.User).ID
			task, err := s.DigitalHumanTask(c.Request.Context(), actor, c.Query("scopeId"), c.Param("id"), byRequest)
			if err != nil {
				shared.GenerationError(c, err)
				return
			}
			c.JSON(200, task)
		}
	}
	r.GET(base+"/tasks/:id", authenticated, read(false))
	r.GET(base+"/requests/:id", authenticated, read(true))
}

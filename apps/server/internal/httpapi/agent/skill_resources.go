package agentapi

import (
	"github.com/gin-gonic/gin"
	"mime"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"path"
)

func registerSkillResources(group *gin.RouterGroup, s *agent.Service) {
	user := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	presentations := skills.PresentationService{DB: s.DB.ORM}
	group.GET("/skills/:skill/styles/:style/images/:image", func(c *gin.Context) {
		body, err := skills.StyleImageContent(c.Param("skill"), c.Query("revision"), c.Param("style"), c.Param("image"))
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("Cache-Control", "private, max-age=86400")
		c.Data(200, "image/webp", body)
	})
	group.GET("/skill-outputs/:id", func(c *gin.Context) {
		name, body, err := s.SkillOutput(c.Request.Context(), user(c), c.Param("id"))
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.Header("Content-Disposition",
			mime.FormatMediaType("attachment",
				map[string]string{"filename": path.Base(name)}))
		c.Header("X-Content-Type-Options", "nosniff")
		c.Data(200, "application/octet-stream", body)
	})
	group.GET("/runs/:id/skill-resource", func(c *gin.Context) {
		name := c.Query("path")
		body, err := s.SkillResource(c.Request.Context(), user(c), c.Param("id"), name)
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.Header("Content-Disposition",
			mime.FormatMediaType("attachment",
				map[string]string{"filename": path.Base(name)}))
		c.Header("X-Content-Type-Options", "nosniff")
		c.Data(200, "application/octet-stream", body)
	})
	group.GET("/skills", func(c *gin.Context) {
		rows, e := presentations.Catalog(c.Request.Context())
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		public := make([]skills.DisplaySkill, 0, len(rows))
		for _, row := range rows {
			public = append(public, row.DisplaySkill)
		}
		c.JSON(200, gin.H{"skills": public})
	})

}

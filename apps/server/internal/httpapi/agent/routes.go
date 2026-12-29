package agentapi

import (
	"strconv"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func Register(r *gin.Engine, accounts *auth.Service, s *agent.Service) {
	registerScriptInputs(r, s)
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	registerProviderLogReview(r.Group("/api/v1/admin/credits", csrf, authenticated, adminOnly), s)
	registerTrials(r.Group("/api/v1/admin/credits/model-trials", csrf, authenticated, adminOnly), s)
	registerVideoReverse(r.Group("/api/v1/tools/video-reverse", csrf, authenticated), s)
	registerMemorySettings(r.Group("/api/v1/admin/agent", csrf, authenticated, adminOnly), s)
	presentations := skills.PresentationService{DB: s.DB.ORM}
	admin := r.Group("/api/v1/admin/agent/skills", csrf, authenticated, adminOnly)
	admin.Use(func(c *gin.Context) { c.Header("Cache-Control", "no-store"); c.Next() })
	admin.GET("", func(c *gin.Context) {
		rows, e := presentations.Catalog(c.Request.Context())
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"skills": rows})
	})
	admin.PUT("/:id", func(c *gin.Context) {
		var in struct {
			Version     *int64  `json:"version"`
			Description string  `json:"description"`
			CoverURL    *string `json:"coverUrl"`
			Category    string  `json:"category"`
			Featured    *bool   `json:"featured"`
		}
		if !transport.BindWithLimit(c, &in, 8192) {
			return
		}
		if in.Version == nil || in.CoverURL == nil || in.Featured == nil {
			shared.AgentError(c, skills.ErrPresentationInvalid)
			return
		}
		row,
			e := presentations.Update(c.Request.Context(),
			c.MustGet("user").(auth.User).ID,
			c.Param("id"),
			skills.Presentation{Version: *in.Version,
				Description: in.Description,
				CoverURL:    *in.CoverURL,
				Category:    in.Category,
				Featured:    *in.Featured})
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group := r.Group("/api/v1/agent", csrf, authenticated, sessionScope(s))
	user := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	registerInteractions(group, s)
	group.GET("/sessions/:id/stream", func(c *gin.Context) { streamAgentSession(c, accounts, s) })
	group.Use(func(c *gin.Context) { c.Header("Cache-Control", "no-store"); c.Next() })
	registerSkillResources(group, s)
	registerUsage(group, s)
	registerRunBudgetPreference(group, s)
	group.GET("/models", func(c *gin.Context) {
		catalog := s.Models.PublicAgentChat
		switch c.Query("scope") {
		case "":
		case "director", "studio", "image-tool":
			catalog = s.Models.PublicChat
		case "script":
			catalog = s.Models.PublicScriptChat
		default:
			shared.AgentError(c, agent.ErrInvalid)
			return
		}
		rows, e := catalog(c.Request.Context())
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"available": s.Available() && len(rows) > 0, "models": rows})
	})

	group.GET("/media-models", func(c *gin.Context) {
		rows, e := s.Models.AgentMediaCatalog(c.Request.Context())
		if canvasID := c.Query("canvasId"); canvasID != "" {
			if _, err := canvas.New(s.DB.ORM).Get(c.Request.Context(), user(c), canvasID); err != nil {
				shared.AgentError(c, err)
				return
			}
			rows, e = s.Models.Public(c.Request.Context())
		}
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		if s.Media == nil || s.Media.Queue == nil {
			for i := range rows {
				rows[i].CanGenerate = false
			}
		}
		c.JSON(200, gin.H{"models": rows})
	})
	group.GET("/sessions/:id/media", func(c *gin.Context) {
		rows, e := s.MediaRequests(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"requests": rows})
	})
	group.POST("/media/:id/decision", func(c *gin.Context) {
		var in struct {
			Revision int64 `json:"revision"`
			Approve  *bool `json:"approve"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		if in.Approve == nil {
			shared.AgentError(c, agent.ErrInvalid)
			return
		}
		row,
			e := s.DecideMedia(c.Request.Context(),
			user(c),
			c.Param("id"),
			agent.MediaDecision{Revision: in.Revision,
				Approve: *in.Approve})
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.GET("/canvases/:id/media", func(c *gin.Context) {
		rows, e := s.CanvasMediaRequests(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"requests": rows})
	})
	group.GET("/canvases/:id/operations", func(c *gin.Context) {
		rows, e := s.CanvasOperations(c.Request.Context(), user(c), c.Param("id"), "")
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"operations": rows})
	})
	group.GET("/sessions/:id/canvas-operations", func(c *gin.Context) {
		rows, e := s.CanvasOperations(c.Request.Context(), user(c), "", c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"operations": rows})
	})
	group.POST("/canvas-operations/:id/decision", func(c *gin.Context) {
		var in struct {
			Status    string `json:"status"`
			ErrorCode string `json:"errorCode"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		row, e := s.DecideCanvasOperation(c.Request.Context(), user(c), c.Param("id"), in.Status, in.ErrorCode)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.POST("/media/:id/batch-decision", func(c *gin.Context) {
		var in agent.MediaBatchDecision
		if !transport.BindWithLimit(c, &in, 8*1024) {
			return
		}
		rows, e := s.DecideMediaBatch(c.Request.Context(), user(c), c.Param("id"), in)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"requests": rows})
	})
	group.POST("/media/:id/canvas-submit", func(c *gin.Context) {
		var in agent.CanvasSubmission
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		row, e := s.SubmitCanvasMedia(c.Request.Context(), user(c), c.Param("id"), in)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.POST("/runs", func(c *gin.Context) {
		var in agent.Input
		if !transport.BindWithLimit(c, &in, 96*1024) {
			return
		}
		row, e := s.AcceptWebRun(c.Request.Context(), user(c), in)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(202, row)
	})
	group.GET("/requests/:id", func(c *gin.Context) {
		row, e := s.Run(c.Request.Context(), user(c), c.Param("id"), true)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.GET("/requests/:id/director-preview", func(c *gin.Context) {
		preview := s.DirectorPreview
		if c.Query("mode") == "inspect" {
			preview = s.InspectDirectorPreview
		} else if c.Query("mode") != "" && c.Query("mode") != "current" {
			shared.AgentError(c, agent.ErrInvalid)
			return
		}
		row, e := preview(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.GET("/canvases/:id/directors/:nodeId/conversation", func(c *gin.Context) {
		row, e := s.DirectorConversation(
			c.Request.Context(), user(c), c.Param("id"), c.Param("nodeId"), c.Query("sessionId"),
		)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.GET("/requests/:id/script-preview", func(c *gin.Context) {
		row, e := s.ScriptPreview(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.GET("/runs/:id", func(c *gin.Context) {
		row, e := s.Run(c.Request.Context(), user(c), c.Param("id"), false)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.GET("/runs/:id/diagnostics", func(c *gin.Context) {
		report, err := s.Diagnostics(c.Request.Context(), user(c), c.Param("id"))
		if err != nil {
			shared.AgentError(c, err)
			return
		}
		c.JSON(200, report)
	})
	group.GET("/runs/:id/events", func(c *gin.Context) {
		after, e := strconv.ParseInt(c.DefaultQuery("after", "0"), 10, 64)
		if e != nil {
			shared.AgentError(c, agent.ErrInvalid)
			return
		}
		limit, e := strconv.Atoi(c.DefaultQuery("limit", "100"))
		if e != nil {
			shared.AgentError(c, agent.ErrInvalid)
			return
		}
		page, e := s.Events(c.Request.Context(), user(c), c.Param("id"), after, limit)
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, page)
	})
	group.POST("/runs/:id/stop", func(c *gin.Context) {
		row, e := s.Stop(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
	group.GET("/sessions", func(c *gin.Context) {
		rows, e := s.Sessions(c.Request.Context(), user(c), c.Query("after"), c.Query("canvasId"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"sessions": rows})
	})
	group.GET("/sessions/:id/todos", func(c *gin.Context) {
		list, e := s.Todos(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, list)
	})
	group.GET("/sessions/:id", func(c *gin.Context) {
		session, runs, e := s.Session(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, gin.H{"session": session, "runs": runs})
	})
	group.GET("/artifacts/:id", func(c *gin.Context) {
		row, e := s.Artifact(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.AgentError(c, e)
			return
		}
		c.JSON(200, row)
	})
}

func registerScriptInputs(r *gin.Engine, s *agent.Service) {
	r.GET("/api/v1/agent-script-inputs/:run/:asset", func(c *gin.Context) {
		asset, err := s.NativeScriptVideo(c.Request.Context(), c.Param("run"), c.Param("asset"), c.Query("token"))
		if err != nil {
			c.AbortWithStatusJSON(404, gin.H{"error": "agent_not_found"})
			return
		}
		shared.ServeAsset(c, s.Media.Storage, asset)
	})

}

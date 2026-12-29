package mediaapi

import (
	"strings"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func Register(r *gin.Engine, accounts *auth.Service, s *generation.Service) {
	s.InputBaseURL = accounts.PublicURL
	registerVoices(r, accounts, s)
	registerTaskActions(r, accounts, s)
	registerCanvasImageBatch(r, s, accounts)
	// The provider has no user session. A task-scoped, expiring AEAD token permits only its frozen input.
	registerGenerationInputs(r, s)
	registerImageUpload(r, accounts, &assets.Service{DB: s.DB.ORM, Storage: s.Storage, Canvases: canvas.New(s.DB.ORM)})
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts)
	userID := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	r.GET("/api/v1/canvases/:id/nodes/:nodeId/generation-history", authenticated, nodeHistoryHandler(s, userID))
	r.POST("/api/v1/admin/connections/:id/test", csrf, authenticated, adminOnly, func(c *gin.Context) {
		var input struct {
			Version int64 `json:"version"`
		}
		if !transport.BindWithLimit(c, &input, 1024) {
			return
		}
		result, err := s.Models.TestConnection(c.Request.Context(), c.Param("id"), input.Version, s.Upstream.Test)
		if err != nil {
			shared.ModelError(c, err)
			return
		}
		c.JSON(200, result)
	})
	r.POST("/api/v1/image-tasks", csrf, authenticated, func(c *gin.Context) {
		var input generation.Input
		if !transport.BindWithLimit(c, &input, 128*1024) {
			return
		}
		task, err := s.Create(c.Request.Context(), userID(c), input)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, task)
	})
	r.GET("/api/v1/image-tasks", authenticated, func(c *gin.Context) {
		var ids []string
		if raw := c.Query("ids"); raw != "" {
			ids = strings.Split(raw, ",")
		}
		scopeIDs, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		tasks, err := s.List(c.Request.Context(), userID(c), ids, scopeIDs...)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, gin.H{"tasks": tasks})
	})
	r.GET("/api/v1/image-tasks/:id", authenticated, func(c *gin.Context) {
		task, err := s.Get(c.Request.Context(), userID(c), c.Param("id"))
		if err == nil && !canvasImageTask(task) {
			err = generation.ErrNotFound
		}
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, task)
	})

	r.POST("/api/v1/video-tasks", csrf, authenticated, func(c *gin.Context) {
		var input generation.Input
		if !transport.BindWithLimit(c, &input, 128*1024) {
			return
		}
		task, err := s.CreateVideo(c.Request.Context(), userID(c), input)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, task)
	})
	r.GET("/api/v1/video-tasks", authenticated, func(c *gin.Context) {
		var ids []string
		if raw := c.Query("ids"); raw != "" {
			ids = strings.Split(raw, ",")
		}
		scopeIDs, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		tasks, err := s.ListVideo(c.Request.Context(), userID(c), ids, scopeIDs...)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, gin.H{"tasks": tasks})
	})
	r.GET("/api/v1/video-tasks/:id", authenticated, func(c *gin.Context) {
		task, err := s.Get(c.Request.Context(), userID(c), c.Param("id"))
		if err == nil && task.Kind != "video" {
			err = generation.ErrNotFound
		}
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, task)
	})
	r.POST("/api/v1/audio-tasks", csrf, authenticated, func(c *gin.Context) {
		var input generation.Input
		if !transport.BindWithLimit(c, &input, 128*1024) {
			return
		}
		task, err := s.CreateAudio(c.Request.Context(), userID(c), input)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, task)
	})
	r.GET("/api/v1/audio-tasks", authenticated, func(c *gin.Context) {
		var ids []string
		if raw := c.Query("ids"); raw != "" {
			ids = strings.Split(raw, ",")
		}
		scopeIDs, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		tasks, err := s.ListAudio(c.Request.Context(), userID(c), ids, scopeIDs...)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, gin.H{"tasks": tasks})
	})
	r.GET("/api/v1/audio-tasks/:id", authenticated, func(c *gin.Context) {
		task, err := s.Get(c.Request.Context(), userID(c), c.Param("id"))
		if err == nil && task.Kind != "audio" {
			err = generation.ErrNotFound
		}
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, task)
	})
	r.GET("/api/v1/image-assets/:id", authenticated, imageAssetHandler(s, userID))
	r.GET("/api/v1/video-assets/:id", authenticated, func(c *gin.Context) {
		asset, err := s.VideoAsset(c.Request.Context(), userID(c), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		shared.ServeAsset(c, s.Storage, asset)
	})
}

func canvasImageTask(task generation.Task) bool { return task.Kind == "image" && task.Source == "" }

func registerCanvasImageBatch(r *gin.Engine, s *generation.Service, accounts *auth.Service) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts)
	r.POST("/api/v1/image-task-batches", csrf, authenticated, func(c *gin.Context) {
		var in generation.CanvasImageBatchInput
		if !transport.BindWithLimit(c, &in, 512*1024) {
			return
		}
		tasks, e := s.CreateCanvasImageBatch(c.Request.Context(), c.MustGet("user").(auth.User).ID, in)
		if e != nil {
			shared.GenerationError(c, e)
			return
		}
		c.JSON(201, gin.H{"tasks": tasks})
	})
}

func registerGenerationInputs(r *gin.Engine, s *generation.Service) {
	r.GET("/api/v1/generation-inputs/:task/:asset", func(c *gin.Context) {
		asset, err := s.VideoInput(c.Request.Context(), c.Param("task"), c.Param("asset"), c.Query("token"))
		if err != nil {
			c.AbortWithStatusJSON(404, gin.H{"error": "image_task_not_found"})
			return
		}
		shared.ServeAsset(c, s.Storage, asset)
	})
}

func nodeHistoryHandler(s *generation.Service, userID func(*gin.Context) string) gin.HandlerFunc {
	return func(c *gin.Context) {
		scopeIDs, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		out, err := s.NodeGenerationHistory(
			c.Request.Context(),
			userID(c),
			c.Param("id"),
			c.Param("nodeId"),
			c.Query("cursor"),
			scopeIDs,
		)
		if err != nil {
			shared.CanvasError(c, err)
			return
		}
		c.JSON(200, out)
	}
}

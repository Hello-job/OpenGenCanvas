package canvasapi

import (
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/scope"
)

func Register(r *gin.Engine, accounts *auth.Service, s *canvas.Service) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts)
	api := r.Group("/api/v1/canvases", csrf, authenticated)
	user := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	api.Use(func(c *gin.Context) {
		ids, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		// Object reads derive scope from persisted ownership, not the UI selection.
		if len(ids) > 0 && c.Param("id") != "" && c.Request.Method != "PUT" {
			err := accounts.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
				p, err := scope.Resource(tx, user(c), "canvases", c.Param("id"), scope.Read)
				if err != nil {
					return err
				}
				if p.ID != ids[0] {
					return scope.ErrNotFound
				}
				return nil
			})
			if err != nil {
				shared.TeamError(c, err)
				return
			}
		}
		c.Next()
	})
	api.GET("", func(c *gin.Context) {
		scopeIDs, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		rows, e := s.ListStudio(c.Request.Context(), user(c), c.Query("studio"), scopeIDs...)
		if e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.JSON(200, gin.H{"canvases": rows})
	})
	registerCanvasCreation(api, s, user)
	api.GET("/:id", func(c *gin.Context) {
		doc, e := s.Get(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.JSON(200, doc)
	})
	api.POST("/:id/collaboration/sync", func(c *gin.Context) {
		var in canvas.SyncInput
		if !transport.BindWithLimit(c, &in, 2048) {
			return
		}
		out, e := s.Sync(c.Request.Context(), user(c), c.Param("id"), in)
		if e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.JSON(200, out)
	})
	api.POST("/:id/collaboration/locks", func(c *gin.Context) {
		var in canvas.LockInput
		if !transport.BindWithLimit(c, &in, 128*1024) {
			return
		}
		if e := s.LockNodes(c.Request.Context(), user(c), c.Param("id"), in); e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.Status(204)
	})
	api.POST("/:id/batch", func(c *gin.Context) {
		var in canvas.Batch
		if !transport.BindWithLimit(c, &in, 4*1024*1024) {
			return
		}
		result, e := s.Save(c.Request.Context(), user(c), c.Param("id"), in)
		if e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.JSON(200, result)
	})
	api.GET("/:id/save-requests/:requestId", func(c *gin.Context) {
		result, e := s.SaveResult(c.Request.Context(), user(c), c.Param("id"), c.Param("requestId"))
		if e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.JSON(200, result)
	})
	api.POST("/:id/lease", func(c *gin.Context) {
		var in canvas.LeaseInput
		if !transport.BindWithLimit(c, &in, 2048) {
			return
		}
		result, e := s.Claim(c.Request.Context(), user(c), c.Param("id"), in)
		if e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.JSON(200, result)
	})
	api.POST("/:id/lease/release", func(c *gin.Context) {
		var in canvas.Access
		if !transport.BindWithLimit(c, &in, 2048) {
			return
		}
		if e := s.Release(c.Request.Context(), user(c), c.Param("id"), in); e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.Status(204)
	})
}

func registerCanvasCreation(api *gin.RouterGroup, s *canvas.Service, user func(*gin.Context) string) {
	api.PUT("/:id/studio-project", func(c *gin.Context) {
		var in canvas.StudioProjectInput
		if !transport.BindWithLimit(c, &in, 64*1024) {
			return
		}
		ids, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		if len(ids) > 0 && ids[0] != in.ScopeID {
			shared.CanvasError(c, canvas.ErrInvalid)
			return
		}
		row, err := s.CreateStudioProject(c.Request.Context(), user(c), c.Param("id"), in)
		if err != nil {
			shared.CanvasError(c, err)
			return
		}
		c.JSON(201, row)
	})
	api.PUT("/:id", func(c *gin.Context) {
		var in struct {
			Name    string `json:"name"`
			ScopeID string `json:"scopeId,omitempty"`
		}
		if !transport.BindWithLimit(c, &in, 2048) {
			return
		}
		ids, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		if len(ids) > 0 {
			if in.ScopeID != "" && in.ScopeID != ids[0] {
				shared.CanvasError(c, canvas.ErrInvalid)
				return
			}
			in.ScopeID = ids[0]
		}
		if in.ScopeID != "" {
			ids = []string{in.ScopeID}
		}
		row, e := s.Create(c.Request.Context(), user(c), c.Param("id"), in.Name, ids...)
		if e != nil {
			shared.CanvasError(c, e)
			return
		}
		c.JSON(201, row)
	})
}

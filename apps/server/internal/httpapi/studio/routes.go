package studioapi

import (
	"errors"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/studio"
)

func studioFail(c *gin.Context, e error) {
	status := 0
	switch {
	case errors.Is(e, studio.ErrInvalid):
		status = 400
	case errors.Is(e, studio.ErrNotFound):
		status = 404
	case errors.Is(e, studio.ErrConflict):
		status = 409
	case errors.Is(e, studio.ErrUnavailable):
		status = 503
	case errors.Is(e, studio.ErrBuild):
		status = 422
	}
	if status == 0 {
		shared.AgentError(c, e)
		return
	}
	c.AbortWithStatusJSON(status, gin.H{"error": e.Error()})
}

func Register(r *gin.Engine, accounts *auth.Service, s *studio.Service, a *agent.Service) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts, "multipart/form-data")
	api := r.Group("/api/v1/studios", csrf, authenticated)
	user := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	registerDirectorImports(api, s, user)
	api.GET("", func(c *gin.Context) {
		rows, e := s.List(c.Request.Context(), user(c))
		if e != nil {
			studioFail(c, e)
			return
		}
		c.JSON(200, gin.H{"projects": rows})
	})
	api.GET("/capabilities", func(c *gin.Context) {
		c.JSON(200, gin.H{"canBuild": s.Sandbox.Available(c.Request.Context()), "canGenerate": a.Available()})
	})
	api.PUT("/:id", func(c *gin.Context) {
		var in struct {
			Name string `json:"name"`
		}
		if !transport.Bind(c, &in) {
			return
		}
		p, e := s.Create(c.Request.Context(), user(c), c.Param("id"), in.Name)
		if e != nil {
			studioFail(c, e)
			return
		}
		c.JSON(201, p)
	})
	api.GET("/:id", func(c *gin.Context) {
		p, e := s.Get(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			studioFail(c, e)
			return
		}
		c.JSON(200, p)
	})
	api.PATCH("/:id", func(c *gin.Context) {
		var in studio.SaveInput
		if !transport.BindWithLimit(c, &in, 2*1024*1024+8192) {
			return
		}
		p, e := s.Save(c.Request.Context(), user(c), c.Param("id"), in)
		if e != nil {
			studioFail(c, e)
			return
		}
		c.JSON(200, p)
	})
	api.DELETE("/:id", func(c *gin.Context) {
		var in struct {
			Revision int64 `json:"revision"`
		}
		if !transport.Bind(c, &in) {
			return
		}
		if e := s.Delete(c.Request.Context(), user(c), c.Param("id"), in.Revision); e != nil {
			studioFail(c, e)
			return
		}
		c.Status(204)
	})
	api.GET("/:id/save-requests/:request", func(c *gin.Context) {
		out, e := s.Receipt(c.Request.Context(), user(c), c.Param("id"), c.Param("request"))
		if e != nil {
			studioFail(c, e)
			return
		}
		c.Data(200, "application/json", out)
	})
	api.GET("/:id/conversation", func(c *gin.Context) {
		out, e := a.StudioConversation(c.Request.Context(), user(c), c.Param("id"))
		if e != nil {
			studioFail(c, e)
			return
		}
		c.JSON(200, out)
	})
	api.POST("/:id/agent-runs/:run/scene-read", func(c *gin.Context) {
		var in agent.StudioSceneResponse
		if !transport.BindWithLimit(c, &in, 65536) {
			return
		}
		if e := a.RespondStudioScene(c.Request.Context(), user(c), c.Param("id"), c.Param("run"), in); e != nil {
			studioFail(c, e)
			return
		}
		c.Status(204)
	})
	registerStudioOutput(api, s, user)
}

func registerStudioOutput(api *gin.RouterGroup, s *studio.Service, user func(*gin.Context) string) {
	api.POST("/:id/build", func(c *gin.Context) {
		var in struct {
			RequestID    string `json:"requestId"`
			BaseRevision int64  `json:"baseRevision"`
			Source       string `json:"source"`
		}
		if !transport.BindWithLimit(c, &in, 65536) {
			return
		}
		var out studio.BuildResult
		e := s.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
			var e error
			out, e = s.Build(tx, user(c), c.Param("id"), in.RequestID, in.Source, in.BaseRevision)
			return e
		})
		if e != nil {
			studioFail(c, e)
			return
		}
		c.JSON(200, out)
	})
	api.POST("/:id/assets", func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, studio.MaxAssetBytes+8192)
		if e := c.Request.ParseMultipartForm(1024 * 1024); e != nil {
			studioFail(c, studio.ErrInvalid)
			return
		}
		if c.Request.MultipartForm != nil {
			defer c.Request.MultipartForm.RemoveAll()
		}
		file, header, e := c.Request.FormFile("file")
		if e != nil {
			studioFail(c, studio.ErrInvalid)
			return
		}
		defer file.Close()
		data, e := io.ReadAll(io.LimitReader(file, studio.MaxAssetBytes+1))
		if e != nil || len(data) > studio.MaxAssetBytes {
			studioFail(c, studio.ErrInvalid)
			return
		}
		out, e := s.Upload(c.Request.Context(), user(c), c.Param("id"), c.PostForm("requestId"), header.Filename, data)
		if e != nil {
			studioFail(c, e)
			return
		}
		c.JSON(201, out)
	})
	api.GET("/:id/assets/:asset", studioAsset(s))
}

func studioAsset(s *studio.Service) gin.HandlerFunc {
	return func(c *gin.Context) {

		v, e := s.Asset(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"), c.Param("asset"))
		if e != nil {
			studioFail(c, e)
			return
		}
		shared.ServeAsset(c, s.Storage, assets.Asset{
			ID:               v.ID,
			ContentType:      v.ContentType,
			ByteSize:         v.ByteSize,
			StorageProfileID: v.StorageProfileID,
			StorageBackend:   v.StorageBackend,
			StorageKey:       v.StorageKey,
			CreatedAt:        v.CreatedAt,
		})

	}
}

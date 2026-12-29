package toolsapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func Register(r *gin.Engine, accounts *auth.Service, s *generation.Service) {
	csrf, authenticated, admin := shared.AccountMiddleware(accounts)
	registerImageCreations(r, csrf, authenticated, s)
	registerImageTemplateAdmin(r, accounts, s)
	registerVideos(r, csrf, authenticated, s)
	registerDigitalHuman(r, csrf, authenticated, s)
	registerProductSets(r, csrf, authenticated, s)
	registerImageStyles(r, csrf, authenticated, s)
	r.POST("/api/v1/tools/image-generator/tasks", csrf, authenticated, func(c *gin.Context) {
		var in generation.ImageToolInput
		if !transport.BindWithLimit(c, &in, 128*1024) {
			return
		}
		task, err := s.CreateToolImages(c.Request.Context(), c.MustGet("user").(auth.User).ID, in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, task)
	})
	r.GET("/api/v1/tools/image-generator/requests/:id", authenticated, func(c *gin.Context) {
		batch, err := s.ToolImageRequest(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Query("scopeId"), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, batch)
	})
	r.GET("/api/v1/tools/image-generator/tasks", authenticated, func(c *gin.Context) {
		in := generation.ImageToolQuery{ScopeID: c.Query("scopeId"), Cursor: c.Query("cursor"),
			Status: c.Query("status"), Search: c.Query("search"), ProductSet: c.Query("productSet") == "true",
			ProductTool: c.Query("productTool"), Legacy: c.Query("legacy") == "true"}
		page, err := s.ToolImages(c.Request.Context(), c.MustGet("user").(auth.User).ID, in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, page)
	})
	r.POST("/api/v1/admin/image-style-previews", csrf, authenticated, admin, func(c *gin.Context) {
		var in generation.ImageToolInput
		if !transport.BindWithLimit(c, &in, 128*1024) {
			return
		}
		batch, err := s.CreateStylePreview(c.Request.Context(), c.MustGet("user").(auth.User).ID, in)
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, batch)
	})
	registerTaskActions(r, csrf, authenticated, s)
	csrfUpload, _, _ := shared.AccountMiddleware(accounts, "multipart/form-data")
	store := &assets.Service{DB: s.DB.ORM, Storage: s.Storage}
	r.POST("/api/v1/tools/image-generator/references", csrfUpload, authenticated,
		uploadReference(store.UploadToolImage, 30*1024*1024, "invalid_image_asset"))
	r.POST("/api/v1/tools/video-generator/references", csrfUpload, authenticated,
		uploadReference(store.UploadToolVideo, 64*1024*1024, "invalid_media_asset"))
	r.POST("/api/v1/tools/digital-human/audio", csrfUpload, authenticated,
		uploadReference(store.UploadToolAudio, 16*1024*1024, "invalid_media_asset"))
}

func registerTaskActions(r *gin.Engine, csrf, authenticated gin.HandlerFunc, s *generation.Service) {
	r.GET("/api/v1/tools/image-generator/tasks/:id", authenticated, func(c *gin.Context) {
		task, err := s.ToolImage(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Query("scopeId"), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, task)
	})
	r.GET("/api/v1/tools/image-generator/tasks/:id/input", authenticated, func(c *gin.Context) {
		input, err := s.ToolImageInput(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			c.Query("scopeId"), c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, input)
	})
	r.POST("/api/v1/tools/image-generator/tasks/:id/reconcile", csrf, authenticated, func(c *gin.Context) {
		var in struct {
			ScopeID string `json:"scopeId"`
		}
		if !transport.BindWithLimit(c, &in, 1024) {
			return
		}
		task, err := s.RequestToolReconcile(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			in.ScopeID, c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(202, task)
	})
}

type referenceUpload func(context.Context, string, string, string, []byte) (assets.Asset, error)

func uploadReference(upload referenceUpload, maxBytes int64, invalid string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes+32768)
		if err := c.Request.ParseMultipartForm(8 * 1024 * 1024); err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": invalid})
			return
		}
		defer c.Request.MultipartForm.RemoveAll()
		var in struct {
			ScopeID   string `json:"scopeId"`
			RequestID string `json:"requestId"`
		}
		metadata := c.PostForm("input")
		decoder := json.NewDecoder(strings.NewReader(metadata))
		decoder.DisallowUnknownFields()
		if len(metadata) > 1024 || decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF {
			c.AbortWithStatusJSON(400, gin.H{"error": invalid})
			return
		}
		file, _, err := c.Request.FormFile("file")
		if err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": invalid})
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
		if err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": invalid})
			return
		}
		asset, err := upload(c.Request.Context(), c.MustGet("user").(auth.User).ID,
			in.ScopeID, in.RequestID, data)
		switch {
		case errors.Is(err, assets.ErrInvalid):
			c.AbortWithStatusJSON(400, gin.H{"error": invalid})
		case errors.Is(err, assets.ErrConflict):
			c.AbortWithStatusJSON(409, gin.H{"error": err.Error()})
		case err != nil:
			shared.GenerationError(c, err)
		default:
			c.JSON(201, asset)
		}
	}
}

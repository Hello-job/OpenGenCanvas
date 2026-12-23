package mediaapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"openmera.local/server/internal/assets"
	"openmera.local/server/internal/auth"
	"openmera.local/server/internal/httpapi/shared"
	"openmera.local/server/internal/scope"
)

func registerMediaUpload(r *gin.Engine, accounts *auth.Service, s *assets.Service) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts, "multipart/form-data")
	r.GET("/api/v1/media-assets", authenticated, func(c *gin.Context) {
		ids, ok := shared.RequestedScope(c)
		if !ok {
			return
		}
		actor := c.MustGet("user").(auth.User).ID
		scopeID := scope.PersonalID(actor)
		if len(ids) > 0 {
			scopeID = ids[0]
		}
		page, err := s.List(c.Request.Context(), actor, scopeID, c.DefaultQuery("kind", "image"), c.Query("cursor"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, page)
	})
	r.GET("/api/v1/media-assets/uploads/:requestId", authenticated, func(c *gin.Context) {
		asset, err := s.MediaUploadReceipt(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Query("canvasId"), c.Param("requestId"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, asset)
	})
	r.POST("/api/v1/media-assets/upload", csrf, authenticated, func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 256*1024*1024+16384)
		if err := c.Request.ParseMultipartForm(8 * 1024 * 1024); err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_image_asset"})
			return
		}
		defer c.Request.MultipartForm.RemoveAll()
		var in assets.MediaUploadInput
		raw := c.PostForm("input")
		d := json.NewDecoder(strings.NewReader(raw))
		d.DisallowUnknownFields()
		if len(raw) > 4096 || d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_image_asset"})
			return
		}
		file, _, err := c.Request.FormFile("file")
		if err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_image_asset"})
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, 256*1024*1024+1))
		if err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_image_asset"})
			return
		}
		asset, err := s.UploadMedia(c.Request.Context(), c.MustGet("user").(auth.User).ID, in, data)
		if errors.Is(err, assets.ErrInvalid) {
			c.AbortWithStatusJSON(400, gin.H{"error": err.Error()})
			return
		}
		if errors.Is(err, assets.ErrConflict) {
			c.AbortWithStatusJSON(409, gin.H{"error": err.Error()})
			return
		}
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(201, asset)
	})
	r.GET("/api/v1/audio-assets/:id", authenticated, func(c *gin.Context) {
		asset, err := s.ReadMedia(c.Request.Context(), c.MustGet("user").(auth.User).ID, "audio", c.Param("id"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		shared.ServeAsset(c, s.Storage, asset)
	})
}

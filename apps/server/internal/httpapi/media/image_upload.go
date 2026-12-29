package mediaapi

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
	"opengencanvas.local/server/internal/httpapi/shared"
)

func registerImageUpload(r *gin.Engine, accounts *auth.Service, s *assets.Service) {
	registerMediaUpload(r, accounts, s)
	registerAgentFiles(r, accounts, s)
	csrf, authenticated, _ := shared.AccountMiddleware(accounts, "multipart/form-data")
	r.POST("/api/v1/image-assets/upload", csrf, authenticated, imageUploadHandler(s.UploadImage))
	r.POST("/api/v1/agent/images/upload", csrf, authenticated, imageUploadHandler(s.UploadAgentImage))
	r.POST("/api/v1/image-assets/annotation", csrf, authenticated, imageUploadHandler(s.UploadAnnotation))
	r.POST("/api/v1/image-assets/composition", csrf, authenticated, imageUploadHandler(s.UploadComposition))
	r.POST("/api/v1/image-assets/panorama", csrf, authenticated, imageUploadHandler(s.UploadPanorama))
	r.POST("/api/v1/image-assets/crop", csrf, authenticated, imageUploadHandler(s.UploadCrop))
	r.POST("/api/v1/image-assets/repaint", csrf, authenticated, imageUploadHandler(s.UploadRepaint))
}

func imageUploadHandler(upload func(context.Context, string, assets.UploadInput, []byte) (assets.Asset, error)) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 30*1024*1024+32768)
		if err := c.Request.ParseMultipartForm(31 * 1024 * 1024); err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_image_asset"})
			return
		}
		defer c.Request.MultipartForm.RemoveAll()
		var in assets.UploadInput
		metadata := c.PostForm("input")
		decoder := json.NewDecoder(strings.NewReader(metadata))
		decoder.DisallowUnknownFields()
		if len(metadata) > 32768 || decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_image_asset"})
			return
		}
		file, _, err := c.Request.FormFile("file")
		if err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_image_asset"})
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, 30*1024*1024+1))
		if err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_image_asset"})
			return
		}
		asset, err := upload(c.Request.Context(), c.MustGet("user").(auth.User).ID, in, data)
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
	}
}

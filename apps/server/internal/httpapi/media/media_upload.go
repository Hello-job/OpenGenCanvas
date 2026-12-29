package mediaapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/scope"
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
		page, err := s.List(c.Request.Context(), actor, scopeID, c.DefaultQuery("kind", "image"),
			c.Query("cursor"), strings.TrimSpace(c.Query("collection")))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, page)
	})
	jsonCSRF, _, _ := shared.AccountMiddleware(accounts, "application/json")
	r.POST("/api/v1/media-assets/collections", jsonCSRF, authenticated, func(c *gin.Context) {
		collectMedia(c, s)
	})
	r.GET("/api/v1/media-assets/uploads/:requestId", authenticated, func(c *gin.Context) {
		asset, err := s.MediaUploadReceipt(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Query("canvasId"), c.Param("requestId"))
		if err != nil {
			shared.GenerationError(c, err)
			return
		}
		c.JSON(200, asset)
	})
	r.POST("/api/v1/media-assets/pdf-text", csrf, authenticated, func(c *gin.Context) {
		extractPDFText(c)
	})
	parts := &uploadParts{streams: make(map[partKey]*partStream)}
	r.DELETE("/api/v1/media-assets/uploads/:requestId/parts", jsonCSRF, authenticated, func(c *gin.Context) {
		parts.Lock()
		defer parts.Unlock()
		parts.drop(partKey{c.MustGet("user").(auth.User).ID, c.Param("requestId")})
		c.Status(204)
	})
	r.POST("/api/v1/media-assets/upload", csrf, authenticated, func(c *gin.Context) {
		uploadMedia(c, s, parts)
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

func collectMedia(c *gin.Context, s *assets.Service) {
	var in assets.CollectionInput
	d := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 128<<10))
	d.DisallowUnknownFields()
	if d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
		c.AbortWithStatusJSON(400, gin.H{"error": "invalid_media_asset"})
		return
	}
	err := s.Collect(c.Request.Context(), c.MustGet("user").(auth.User).ID, in)
	if errors.Is(err, assets.ErrInvalid) {
		c.AbortWithStatusJSON(400, gin.H{"error": "invalid_media_asset"})
		return
	}
	if err != nil {
		shared.GenerationError(c, err)
		return
	}
	c.Status(204)
}

func extractPDFText(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, (20<<20)+16384)
	if c.Request.ParseMultipartForm(4<<20) != nil {
		c.AbortWithStatusJSON(400, gin.H{"error": "invalid_agent_file"})
		return
	}
	defer c.Request.MultipartForm.RemoveAll()
	file, _, err := c.Request.FormFile("file")
	if err != nil {
		c.AbortWithStatusJSON(400, gin.H{"error": "invalid_agent_file"})
		return
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, (20<<20)+1))
	if err != nil || len(raw) > 20<<20 || len(raw) < 5 || string(raw[:5]) != "%PDF-" {
		c.AbortWithStatusJSON(400, gin.H{"error": "invalid_agent_file"})
		return
	}
	text, _, err := assets.ExtractDocument(c.Request.Context(), "reference.pdf", raw)
	if err != nil || strings.TrimSpace(text) == "" {
		c.AbortWithStatusJSON(400, gin.H{"error": "agent_file_no_text"})
		return
	}
	c.JSON(200, gin.H{"text": text})
}

func uploadMedia(c *gin.Context, s *assets.Service, parts *uploadParts) {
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
	if c.PostForm("total") != "" {
		var ok bool
		// A paused upload may span edits. The final part is authorized with the fresh
		// canvas revision and lock proof; the account, scope and lease stay fixed.
		identity := in
		identity.CanvasRevision = 0
		identity.Collaboration = nil
		key, _ := json.Marshal(identity)
		data, ok = parts.appendPart(c, c.MustGet("user").(auth.User).ID, in, string(key), data)
		if !ok {
			return
		}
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
}

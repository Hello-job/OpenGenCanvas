package mediaapi

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
)

func registerAgentFiles(r *gin.Engine, accounts *auth.Service, s *assets.Service) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts, "multipart/form-data")
	r.POST("/api/v1/agent/files/upload", csrf, authenticated, func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 20*1024*1024+16384)
		if err := c.Request.ParseMultipartForm(20*1024*1024 + 16384); err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "agent_file_too_large"})
			return
		}
		defer c.Request.MultipartForm.RemoveAll()
		var input struct {
			RequestID string `json:"requestId"`
		}
		metadata := c.PostForm("input")
		decoder := json.NewDecoder(strings.NewReader(metadata))
		decoder.DisallowUnknownFields()
		if len(metadata) > 512 || decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_agent_file"})
			return
		}
		file, header, err := c.Request.FormFile("file")
		if err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_agent_file"})
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, 20*1024*1024+1))
		if err != nil {
			c.AbortWithStatusJSON(400, gin.H{"error": "invalid_agent_file"})
			return
		}
		result, err := s.UploadAgentFile(c.Request.Context(), c.MustGet("user").(auth.User).ID, input.RequestID, header.Filename, data)
		if err != nil {
			agentFileFail(c, err)
			return
		}
		c.JSON(201, result)
	})
	_, authenticatedRead, _ := shared.AccountMiddleware(accounts)
	read := func(c *gin.Context, metadata bool) {
		c.Header("Cache-Control", "no-store")
		file, err := s.AgentFile(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"))
		if err != nil {
			agentFileFail(c, err)
			return
		}
		if metadata {
			c.JSON(200, file)
			return
		}
		c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": file.Name}))
		c.Header("X-Content-Type-Options", "nosniff")
		shared.ServeAsset(c, s.Storage, assets.Asset{
			ID:               file.ID,
			UserID:           file.UserID,
			ContentType:      file.ContentType,
			ByteSize:         file.ByteSize,
			StorageProfileID: file.StorageProfileID,
			StorageBackend:   file.StorageBackend,
			StorageKey:       file.StorageKey,
			CreatedAt:        file.CreatedAt,
		})
	}
	r.GET("/api/v1/agent/files/:id", authenticatedRead, func(c *gin.Context) { read(c, false) })
	r.GET("/api/v1/agent/files/:id/metadata", authenticatedRead, func(c *gin.Context) { read(c, true) })
}

func agentFileFail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, assets.ErrFileInvalid), errors.Is(err, assets.ErrFileNoText), errors.Is(err, assets.ErrFileTooLarge):
		c.AbortWithStatusJSON(400, gin.H{"error": err.Error()})
	case errors.Is(err, assets.ErrConflict):
		c.AbortWithStatusJSON(409, gin.H{"error": err.Error()})
	case errors.Is(err, gorm.ErrRecordNotFound):
		c.AbortWithStatusJSON(404, gin.H{"error": "agent_file_not_found"})
	default:
		shared.GenerationError(c, err)
	}
}

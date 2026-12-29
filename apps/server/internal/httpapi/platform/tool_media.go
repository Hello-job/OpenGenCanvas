package platformapi

import (
	"errors"
	"io"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/toolmedia"
)

func registerToolMedia(r *gin.Engine, accounts *auth.Service, service toolmedia.Service) {
	csrf, authenticated, adminOnly := shared.AccountMiddleware(accounts, "multipart/form-data")
	read := func(c *gin.Context) {
		catalog, err := service.Get(c.Request.Context())
		respondToolMedia(c, catalog, err)
	}
	r.GET("/api/v1/tool-media", authenticated, read)
	asset := func(c *gin.Context) {
		file, err := service.Asset(c.Request.Context(), c.Param("slot"), c.Param("id"))
		if err != nil {
			respondToolMedia(c, nil, err)
			return
		}
		shared.ServeAsset(c, service.Store, file)
	}
	r.GET("/api/v1/tool-media/:slot/:id", authenticated, asset)
	r.HEAD("/api/v1/tool-media/:slot/:id", authenticated, asset)
	admin := r.Group("/api/v1/admin/settings/tool-media", csrf, authenticated, adminOnly)
	admin.GET("", read)
	admin.POST("/:slot", func(c *gin.Context) {
		slot := c.Param("slot")
		version, data, err := readToolMediaForm(c, toolmedia.Limit(slot))
		if err != nil {
			respondToolMedia(c, nil, err)
			return
		}
		actor := c.MustGet("user").(auth.User).ID
		catalog, err := service.Update(c.Request.Context(), actor, slot, version, data)
		respondToolMedia(c, catalog, err)
	})
}

func readToolMediaForm(c *gin.Context, limit int) (int64, []byte, error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, int64(limit)+8192)
	if err := c.Request.ParseMultipartForm(1 << 20); err != nil {
		return 0, nil, platform.ErrInvalid
	}
	defer c.Request.MultipartForm.RemoveAll()
	version, err := strconv.ParseInt(c.PostForm("version"), 10, 64)
	if err != nil || version < 1 {
		return 0, nil, platform.ErrInvalid
	}
	file, header, err := c.Request.FormFile("file")
	if c.PostForm("reset") == "1" && errors.Is(err, http.ErrMissingFile) {
		return version, nil, nil
	}
	if err != nil {
		return 0, nil, platform.ErrInvalid
	}
	defer file.Close()
	if c.PostForm("reset") != "" || header.Size == 0 || header.Size > int64(limit) {
		return 0, nil, platform.ErrInvalid
	}
	data, err := io.ReadAll(io.LimitReader(file, int64(limit)+1))
	if err != nil || len(data) == 0 || len(data) > limit {
		return 0, nil, platform.ErrInvalid
	}
	return version, data, nil
}

func respondToolMedia(c *gin.Context, result any, err error) {
	c.Header("Cache-Control", "private, no-store")
	switch {
	case err == nil:
		c.JSON(200, result)
	case errors.Is(err, gorm.ErrRecordNotFound):
		c.AbortWithStatusJSON(404, gin.H{"error": "not_found"})
	default:
		if !transport.PlatformError(c, err) {
			c.AbortWithStatusJSON(500, gin.H{"error": "internal_error"})
		}
	}
}

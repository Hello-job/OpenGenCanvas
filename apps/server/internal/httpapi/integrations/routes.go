package integrationsapi

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"net/url"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/integrations/feishu"
)

func Register(r *gin.Engine, accounts *auth.Service, service *feishu.Service) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts)
	api := r.Group("/api/v1/integrations/feishu", csrf, authenticated)
	api.Use(func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Header("Referrer-Policy", "no-referrer")
		user := c.MustGet("user").(auth.User).ID
		if err := accounts.Limit(c.Request.Context(), "feishu:"+user, 60, time.Minute); err != nil {
			transport.Fail(c, err)
			return
		}
		c.Next()
	})
	api.GET("", func(c *gin.Context) {
		raw, _ := c.Cookie(transport.SessionCookie)
		result, err := service.Status(c.Request.Context(), c.MustGet("user").(auth.User).ID, raw)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(http.StatusOK, result)
	})
	registerSetup(api, service)
	registerPreferences(api, service)
	api.POST("/authorize", func(c *gin.Context) {
		raw, _ := c.Cookie(transport.SessionCookie)
		target, err := service.Authorize(c.Request.Context(), c.MustGet("user").(auth.User).ID, raw)
		if err != nil {
			fail(c, err)
			return
		}
		parsed, err := url.Parse(target)
		if err != nil {
			fail(c, feishu.ErrProvider)
			return
		}
		id := sha256.Sum256([]byte(parsed.Query().Get("state")))
		c.JSON(http.StatusOK, gin.H{"authorizationUrl": target, "requestId": hex.EncodeToString(id[:])})
	})
	api.GET("/callback", func(c *gin.Context) {
		raw, _ := c.Cookie(transport.SessionCookie)
		err := service.Complete(c.Request.Context(), c.MustGet("user").(auth.User).ID, raw,
			c.Query("state"), c.Query("code"), c.Query("error"))
		status := "connected"
		if err != nil {
			status = "failed"
		}
		c.Header("Referrer-Policy", "no-referrer")
		c.Header("Cache-Control", "no-store")
		id := sha256.Sum256([]byte(c.Query("state")))
		c.Redirect(http.StatusSeeOther,
			accounts.PublicURL+"/integrations?feishu="+status+"&request="+hex.EncodeToString(id[:]))
	})
	api.DELETE("", func(c *gin.Context) {
		if err := service.Disconnect(c.Request.Context(), c.MustGet("user").(auth.User).ID); err != nil {
			fail(c, err)
			return
		}
		c.Status(http.StatusNoContent)
	})
	api.POST("/documents", func(c *gin.Context) {
		var in struct {
			RequestID string `json:"requestId"`
			URL       string `json:"url"`
		}
		if !transport.Bind(c, &in) {
			return
		}
		raw, _ := c.Cookie(transport.SessionCookie)
		file, err := service.Import(c.Request.Context(), c.MustGet("user").(auth.User).ID, raw, in.RequestID, in.URL)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(http.StatusOK, file)
	})
}

func fail(c *gin.Context, err error) {
	if transport.PlatformError(c, err) {
		return
	}
	status := 0
	switch {
	case errors.Is(err, feishu.ErrInvalid), errors.Is(err, feishu.ErrUnsupported),
		errors.Is(err, feishu.ErrAccount), errors.Is(err, assets.ErrFileNoText):
		status = http.StatusBadRequest
	case errors.Is(err, feishu.ErrSetupDenied), errors.Is(err, feishu.ErrPermission),
		errors.Is(err, feishu.ErrCapability):
		status = http.StatusForbidden
	case errors.Is(err, feishu.ErrAuthorization), errors.Is(err, feishu.ErrScope), errors.Is(err, feishu.ErrConflict),
		errors.Is(err, feishu.ErrSetupExpired), errors.Is(err, feishu.ErrBusy),
		errors.Is(err, feishu.ErrDocumentChanged), errors.Is(err, assets.ErrConflict):
		status = http.StatusConflict
	case errors.Is(err, assets.ErrFileTooLarge):
		status = http.StatusRequestEntityTooLarge
	case errors.Is(err, feishu.ErrUnavailable):
		status = http.StatusServiceUnavailable
	case errors.Is(err, feishu.ErrProvider):
		status = http.StatusBadGateway
	}
	if status == 0 {
		transport.Fail(c, err)
		return
	}
	c.AbortWithStatusJSON(status, gin.H{"error": err.Error()})
}

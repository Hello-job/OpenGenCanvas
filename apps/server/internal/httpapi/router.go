package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"io"
	"log/slog"
	"net/http"
	"opengencanvas.local/server/internal/httpapi/shared"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	accountsapi "opengencanvas.local/server/internal/httpapi/accounts"
	teamsapi "opengencanvas.local/server/internal/httpapi/teams"
	"opengencanvas.local/server/internal/observability"
)

type Readiness func(context.Context) error

// Only the creation endpoints accept a single user action as authorization.
// Admin trials, external clients' workflows and background jobs keep their own rules.
func creationEndpoint(path string) bool {
	switch path {
	case "/api/v1/agent/runs",
		"/api/v1/image-tasks", "/api/v1/image-task-batches", "/api/v1/video-tasks", "/api/v1/audio-tasks",
		"/api/v1/audio-voice-clones", "/api/v1/audio-voice-previews",
		"/api/v1/tools/image-generator/tasks", "/api/v1/tools/video-generator/tasks",
		"/api/v1/tools/digital-human/tasks", "/api/v1/tools/video-reverse/tasks":
		return true
	}
	return false
}

func New(ready Readiness, logger *slog.Logger, accounts ...*auth.Service) *gin.Engine {
	return NewObserved(ready, logger, nil, accounts...)
}

func NewObserved(ready Readiness, logger *slog.Logger, monitor *observability.Monitor,
	accounts ...*auth.Service) *gin.Engine {
	r := gin.New()
	if monitor != nil {
		r.Use(monitor.HTTP)
	}
	_ = r.SetTrustedProxies(nil)
	r.Use(func(c *gin.Context) {
		b := make([]byte, 16)
		_, _ = rand.Read(b)
		id := hex.EncodeToString(b)
		c.Header("X-Request-ID", id)
		c.Header("Cache-Control", "no-store")
		// A browser tab opened before the unit migration must reload before it
		// can display balances, authorize a new debit or write monetary settings.
		approval := c.GetHeader("X-OpenGenCanvas-Credit-Confirmation")
		money := strings.Contains(c.FullPath(), "/credit") || (approval != "" && approval != "request")
		if money && shared.OutdatedCreditScale(c) {
			c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "credit_confirmation_required",
				"message": "请更新客户端并重新确认积分"})
			return
		}
		if c.Request.Method == http.MethodPost {
			if approval == credits.SubmitCreation && !creationEndpoint(c.FullPath()) {
				approval = "request"
			}
			ctx := credits.WithConfirmation(c.Request.Context(), approval)
			c.Request = c.Request.WithContext(ctx)
		}
		start := time.Now()
		c.Next()
		if monitor == nil {
			logger.Info("http", "request_id", id, "method", c.Request.Method,
				"path", c.FullPath(), "status", c.Writer.Status(), "duration_ms", time.Since(start).Milliseconds())
		}
	})
	// Gin's default recovery log includes request headers (including Cookie).
	r.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) {
		logger.Error("HTTP handler panic", "request_id", c.Writer.Header().Get("X-Request-ID"))
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "internal_error"})
	}))
	r.GET("/healthz", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) })
	r.GET("/api/v1/system/status", func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()
		if err := ready(ctx); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "unavailable"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "ready"})
	})
	if len(accounts) > 0 && accounts[0] != nil {
		if monitor != nil {
			csrf, authenticated, _ := shared.AccountMiddleware(accounts[0])
			r.POST("/api/v1/system/browser-errors", csrf, authenticated, monitor.BrowserError)
		}
		accountsapi.Register(r, accounts[0], logger)
		teamsapi.Register(r, accounts[0])
	}
	r.NoRoute(func(c *gin.Context) { c.JSON(http.StatusNotFound, gin.H{"error": "not_found"}) })
	return r
}

package accountsapi

import (
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func Register(r *gin.Engine, s *auth.Service, logger *slog.Logger) {

	csrf, authenticated, adminOnly := shared.AccountMiddleware(s)
	limit := func(c *gin.Context, key string, max int) bool {
		if err := s.Limit(c.Request.Context(), key, max, 15*time.Minute); err != nil {
			transport.Fail(c, err)
			return false
		}
		return true
	}
	api := r.Group("/api/v1/auth", csrf)
	registerGoogle(api, s, authenticated)
	api.GET("/options", authOptionsHandler(s))
	api.POST("/login", func(c *gin.Context) {
		if !limit(c, "login:ip:"+c.ClientIP(), 60) {
			return
		}
		var body struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if !transport.Bind(c, &body) {
			return
		}
		if !limit(c, "login:email:"+strings.ToLower(strings.TrimSpace(body.Email)), 10) {
			return
		}
		u, raw, err := s.Login(c.Request.Context(), body.Email, body.Password)
		if err != nil {
			transport.Fail(c, err)
			return
		}
		setSessionCookie(c, s.PublicURL, raw)
		c.JSON(200, u)
	})
	api.POST("/logout", logoutHandler(s))
	api.GET("/me", authenticated, func(c *gin.Context) { c.JSON(200, c.MustGet("user")) })
	api.POST("/password", authenticated, func(c *gin.Context) {
		u := c.MustGet("user").(auth.User)
		if !limit(c, "change:"+u.ID, 10) {
			return
		}
		var b struct {
			CurrentPassword string `json:"currentPassword"`
			Password        string `json:"password"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		if err := s.ChangePassword(c.Request.Context(), u.ID, b.CurrentPassword, b.Password); err != nil {
			transport.Fail(c, err)
			return
		}
		setSessionCookie(c, s.PublicURL, "")
		c.Status(204)
	})
	api.POST("/forgot-password", func(c *gin.Context) {
		if !limit(c, "forgot:ip:"+c.ClientIP(), 10) {
			return
		}
		var b struct {
			Email string `json:"email"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		// Same response for missing, disabled, throttled and undeliverable accounts.
		if err := s.Limit(c.Request.Context(), "forgot:email:"+strings.ToLower(strings.TrimSpace(b.Email)), 3, 15*time.Minute); err == nil {
			if err := s.ForgotPassword(c.Request.Context(), b.Email); err != nil {
				logger.Warn("password reset delivery failed")
			}
		}
		c.Status(202)
	})
	api.POST("/reset-password", func(c *gin.Context) {
		if !limit(c, "reset:ip:"+c.ClientIP(), 30) {
			return
		}
		var b struct {
			Token    string `json:"token"`
			Password string `json:"password"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		if err := s.ResetPassword(c.Request.Context(), b.Token, b.Password); err != nil {
			transport.Fail(c, err)
			return
		}
		setSessionCookie(c, s.PublicURL, "")
		c.Status(204)
	})
	admin := r.Group("/api/v1/admin", csrf, authenticated, adminOnly)
	admin.GET("/users", func(c *gin.Context) {
		offset, err := strconv.Atoi(c.DefaultQuery("offset", "0"))
		if err != nil || offset < 0 || offset > 100000 {
			transport.Fail(c, auth.ErrInvalid)
			return
		}
		users, err := s.ListUsers(c.Request.Context(), offset)
		if err != nil {
			transport.Fail(c, err)
			return
		}
		c.JSON(200, gin.H{"users": users})
	})
	admin.POST("/users", func(c *gin.Context) {
		var b struct {
			Email string `json:"email"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		u, url, err := s.CreateUser(c.Request.Context(), c.MustGet("user").(auth.User).ID, b.Email)
		if err != nil {
			transport.Fail(c, err)
			return
		}
		c.JSON(201, gin.H{"user": u, "setupUrl": url})
	})
	admin.PATCH("/users/:id", func(c *gin.Context) {
		var b auth.UserUpdate
		if !transport.Bind(c, &b) {
			return
		}
		actor := c.MustGet("user").(auth.User).ID
		if err := s.UpdateUser(c.Request.Context(), actor, c.Param("id"), b); err != nil {
			transport.Fail(c, err)
			return
		}
		c.Status(204)
	})
	admin.POST("/users/:id/reset-password", func(c *gin.Context) {
		url, err := s.AdminReset(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id"))
		if err != nil {
			transport.Fail(c, err)
			return
		}
		c.JSON(200, gin.H{"setupUrl": url})
	})
}

func setSessionCookie(c *gin.Context, publicURL, raw string) {

	age := int(auth.SessionTTL.Seconds())
	expires := time.Now().Add(auth.SessionTTL)
	if raw == "" {
		age = -1
		expires = time.Unix(1, 0)
	}
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     transport.SessionCookie,
		Value:    raw,
		Path:     "/",
		MaxAge:   age,
		Expires:  expires,
		HttpOnly: true,
		Secure:   strings.HasPrefix(publicURL, "https://"),
		SameSite: http.SameSiteLaxMode,
	})

}

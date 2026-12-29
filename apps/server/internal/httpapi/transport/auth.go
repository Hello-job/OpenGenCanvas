package transport

import (
	"mime"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
)

const SessionCookie = "opengencanvas_session"

// AccountMiddleware enforces origin, session and role checks. The host can attach
// additional access rules to the request context. Admin requests clear the scoped actor.
func AccountMiddleware(s *auth.Service, decorate func(*gin.Context, string),
	contentTypes ...string) (gin.HandlerFunc, gin.HandlerFunc, gin.HandlerFunc) {
	// No CORS is enabled. Mutations require an exact configured origin and a custom
	// header (cross-site HTML forms cannot set it); JSON alone is not sufficient.
	csrf := func(c *gin.Context) {
		if c.Request.Method == "GET" || c.Request.Method == "HEAD" {
			c.Next()
			return
		}
		media, _, _ := mime.ParseMediaType(c.GetHeader("Content-Type"))
		allowed := media == "application/json"
		for _, contentType := range contentTypes {
			if media == contentType {
				allowed = true
			}
		}
		origin := c.GetHeader("Origin")
		trustedOrigin := origin == s.PublicURL || (s.AdminPublicURL != "" && origin == s.AdminPublicURL)
		if !trustedOrigin || c.GetHeader("X-OpenGenCanvas-Request") != "1" || !allowed {
			Fail(c, auth.ErrForbidden)
			return
		}
		c.Next()
	}
	authenticated := func(c *gin.Context) {
		raw, _ := c.Cookie(SessionCookie)
		u, err := s.Authenticate(c.Request.Context(), raw)
		if err != nil {
			Fail(c, err)
			return
		}
		c.Set("user", u)
		if decorate != nil {
			decorate(c, u.ID)
		}
		c.Next()
	}
	adminOnly := func(c *gin.Context) {
		if c.MustGet("user").(auth.User).Role != "admin" {
			Fail(c, auth.ErrForbidden)
			return
		}
		if decorate != nil {
			decorate(c, "")
		}
		c.Next()
	}
	return csrf, authenticated, adminOnly
}

package accountsapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/transport"
)

const googleCookie = "opengencanvas_google_challenge"

func registerGoogle(api *gin.RouterGroup, s *auth.Service, authenticated gin.HandlerFunc) {
	limited := func(c *gin.Context) {
		if err := s.Limit(c.Request.Context(), "google:ip:"+c.ClientIP(), 90, 15*time.Minute); err != nil {
			transport.Fail(c, err)
			return
		}
		c.Next()
	}
	api.GET("/google/link", authenticated, googleLinkHandler(s))
	api.POST("/google/challenge", limited, googleChallengeHandler(s))
	api.POST("/google/login", limited, googleLoginHandler(s))
	api.POST("/google/link", authenticated, limited, googleBindHandler(s))
	api.DELETE("/google/link", authenticated, limited, googleUnbindHandler(s))
}

func setGoogleCookie(c *gin.Context, publicURL, raw string) {
	age := int(auth.GoogleChallengeTTL.Seconds())
	if raw == "" {
		age = -1
	}
	http.SetCookie(c.Writer, &http.Cookie{
		Name: googleCookie, Value: raw, Path: "/api/v1/auth", MaxAge: age,
		HttpOnly: true, Secure: strings.HasPrefix(publicURL, "https://"), SameSite: http.SameSiteLaxMode,
	})
}

func googleLinkHandler(s *auth.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		link, err := s.GoogleLink(c.Request.Context(), c.MustGet("user").(auth.User).ID)
		if err != nil {
			transport.Fail(c, err)
			return
		}
		c.JSON(200, link)
	}
}

func googleChallengeHandler(s *auth.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		var body struct {
			Intent string `json:"intent"`
		}
		if !transport.Bind(c, &body) {
			return
		}
		session, _ := c.Cookie(transport.SessionCookie)
		userID := ""
		if body.Intent == "bind" {
			user, err := s.Authenticate(c.Request.Context(), session)
			if err != nil {
				transport.Fail(c, err)
				return
			}
			userID = user.ID
		}
		previous, _ := c.Cookie(googleCookie)
		nonce, raw, err := s.BeginGoogle(c.Request.Context(), body.Intent, userID, session, previous)
		if err != nil {
			transport.Fail(c, err)
			return
		}
		setGoogleCookie(c, s.PublicURL, raw)
		c.JSON(200, gin.H{"nonce": nonce})
	}
}

func googleLoginHandler(s *auth.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		var body struct {
			Credential string `json:"credential"`
		}
		if !transport.Bind(c, &body) {
			return
		}
		raw, _ := c.Cookie(googleCookie)
		user, session, err := s.LoginGoogle(c.Request.Context(), raw, body.Credential)
		if err != nil {
			transport.Fail(c, err)
			return
		}
		setGoogleCookie(c, s.PublicURL, "")
		setSessionCookie(c, s.PublicURL, session)
		c.JSON(200, user)
	}
}

func googleBindHandler(s *auth.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		var body struct {
			Credential string `json:"credential"`
		}
		if !transport.Bind(c, &body) {
			return
		}
		raw, _ := c.Cookie(googleCookie)
		session, _ := c.Cookie(transport.SessionCookie)
		link, err := s.LinkGoogle(c.Request.Context(), c.MustGet("user").(auth.User).ID, session, raw, body.Credential)
		if err != nil {
			transport.Fail(c, err)
			return
		}
		setGoogleCookie(c, s.PublicURL, "")
		c.JSON(200, link)
	}
}

func googleUnbindHandler(s *auth.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		session, _ := c.Cookie(transport.SessionCookie)
		if err := s.UnlinkGoogle(c.Request.Context(), c.MustGet("user").(auth.User).ID, session); err != nil {
			transport.Fail(c, err)
			return
		}
		setGoogleCookie(c, s.PublicURL, "")
		setSessionCookie(c, s.PublicURL, "")
		c.Status(204)
	}
}

func authOptionsHandler(s *auth.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.JSON(200, gin.H{
			"passwordResetByEmail": s.Mailer != nil,
			"registrationEnabled":  false,
			"googleClientId":       s.GoogleClientID(),
		})
	}
}

func logoutHandler(s *auth.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		challenge, _ := c.Cookie(googleCookie)
		if err := s.CancelGoogle(c.Request.Context(), challenge); err != nil {
			transport.Fail(c, err)
			return
		}
		raw, _ := c.Cookie(transport.SessionCookie)
		if err := s.Logout(c.Request.Context(), raw); err != nil {
			transport.Fail(c, err)
			return
		}
		setSessionCookie(c, s.PublicURL, "")
		if challenge != "" {
			setGoogleCookie(c, s.PublicURL, "")
		}
		c.Status(204)
	}
}

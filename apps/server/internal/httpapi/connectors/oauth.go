package connectorsapi

import (
	"errors"
	"mime"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/connectors"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerConnectorOAuth(r *gin.Engine, accounts *auth.Service, s *connectors.Service) {
	// OAuth public endpoints use PKCE and registered redirects. They never accept
	// a browser login cookie as authorization for Agent execution.
	oauth := r.Group("/api/v1/oauth")
	oauth.Use(func(c *gin.Context) {
		if e := accounts.Limit(c.Request.Context(), "connector-oauth:"+c.ClientIP(), 120, 15*time.Minute); e != nil {
			transport.Fail(c, e)
			return
		}
		c.Header("Cache-Control", "no-store")
		c.Header("Pragma", "no-cache")
		c.Header("Referrer-Policy", "no-referrer")
		c.Next()
	})
	oauth.POST("/register", func(c *gin.Context) {
		var in struct {
			Name            string   `json:"client_name"`
			Redirects       []string `json:"redirect_uris"`
			Method          string   `json:"token_endpoint_auth_method"`
			GrantTypes      []string `json:"grant_types"`
			ResponseTypes   []string `json:"response_types"`
			ClientURI       string   `json:"client_uri"`
			LogoURI         string   `json:"logo_uri"`
			Scope           string   `json:"scope"`
			ApplicationType string   `json:"application_type"`
		}
		if !transport.Bind(c, &in) {
			return
		}
		if in.Method != "" && in.Method != "none" {
			c.JSON(400, gin.H{"error": "invalid_client_metadata"})
			return
		}
		// Native clients such as Codex send this optional OIDC metadata. It
		// describes the client only; redirects and public-client auth still
		// follow the same validation for every application type.
		if in.ApplicationType != "" && in.ApplicationType != "native" && in.ApplicationType != "web" {
			c.JSON(400, gin.H{"error": "invalid_client_metadata"})
			return
		}
		for _, v := range in.GrantTypes {
			if v != "authorization_code" && v != "refresh_token" {
				c.JSON(400, gin.H{"error": "invalid_client_metadata"})
				return
			}
		}
		for _, v := range in.ResponseTypes {
			if v != "code" {
				c.JSON(400, gin.H{"error": "invalid_client_metadata"})
				return
			}
		}
		client, e := s.Register(c.Request.Context(), in.Name, in.Redirects)
		if e != nil {
			if errors.Is(e, connectors.ErrInvalid) {
				c.JSON(400, gin.H{"error": "invalid_client_metadata"})
			} else {
				transport.Fail(c, e)
			}
			return
		}
		out := gin.H{
			"client_id":                  client.ID,
			"client_name":                client.Name,
			"redirect_uris":              client.RedirectURIs,
			"token_endpoint_auth_method": "none",
			"grant_types":                []string{"authorization_code", "refresh_token"},
			"response_types":             []string{"code"},
		}
		if in.ApplicationType != "" {
			out["application_type"] = in.ApplicationType
		}
		c.JSON(201, out)
	})
	oauth.GET("/authorize", func(c *gin.Context) {
		if c.Query("response_type") != "code" {
			c.JSON(400, gin.H{"error": "unsupported_response_type"})
			return
		}
		a, e := s.Begin(
			c.Request.Context(),
			c.Query("client_id"),
			c.Query("redirect_uri"),
			c.Query("state"),
			c.Query("code_challenge"),
			c.Query("code_challenge_method"),
			c.Query("scope"),
			c.Query("resource"),
		)
		if e != nil {
			if errors.Is(e, connectors.ErrInvalid) || errors.Is(e, connectors.ErrNotFound) {
				c.JSON(400, gin.H{"error": "invalid_request"})
			} else {
				transport.Fail(c, e)
			}
			return
		}
		c.Redirect(302, s.PublicURL+"/connect/authorize?request="+a.ID)
	})
	form := func(c *gin.Context) bool {
		media, _, _ := mime.ParseMediaType(c.GetHeader("Content-Type"))
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8192)
		if media != "application/x-www-form-urlencoded" || c.Request.ParseForm() != nil {
			c.JSON(400, gin.H{"error": "invalid_request"})
			return false
		}
		return true
	}
	oauth.POST("/token", func(c *gin.Context) {
		if !form(c) {
			return
		}
		credential := c.Request.PostForm.Get("code")
		if c.Request.PostForm.Get("grant_type") == "refresh_token" {
			credential = c.Request.PostForm.Get("refresh_token")
		}
		out, e := s.Exchange(
			c.Request.Context(),
			c.Request.PostForm.Get("grant_type"),
			credential,
			c.Request.PostForm.Get("client_id"),
			c.Request.PostForm.Get("redirect_uri"),
			c.Request.PostForm.Get("code_verifier"),
			c.Request.PostForm.Get("resource"),
			c.Request.PostForm.Get("scope"),
		)
		if e != nil {
			if errors.Is(e, connectors.ErrGrant) || errors.Is(e, auth.ErrUnauthorized) {
				c.JSON(400, gin.H{"error": "invalid_grant"})
			} else {
				transport.Fail(c, e)
			}
			return
		}
		c.JSON(200, out)
	})
	oauth.POST("/revoke", func(c *gin.Context) {
		if !form(c) {
			return
		}
		if e := s.RevokeToken(c.Request.Context(), c.Request.PostForm.Get("token"), c.Request.PostForm.Get("client_id")); e != nil {
			transport.Fail(c, e)
			return
		}
		c.Status(200)
	})
}

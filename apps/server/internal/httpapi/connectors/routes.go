package connectorsapi

import (
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/connectors"
	connectormcp "opengencanvas.local/server/internal/connectors/mcp"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func Register(r *gin.Engine, accounts *auth.Service, agents *agent.Service) {
	oauth := &connectors.Service{DB: agents.DB, PublicURL: accounts.PublicURL}
	delegator := &connectors.Delegator{OAuth: oauth, Agent: agents}

	registerConnectorManagement(r, accounts, oauth)
	registerConnectorOAuth(r, accounts, oauth)
	registerRunStream(r, accounts, delegator)
	connectormcp.RegisterMetadata(r, oauth)
	transport := connectormcp.NewHandler(delegator)
	r.Any("/api/v1/mcp", func(c *gin.Context) {
		if !connectorTransportAllowed(c, accounts, oauth.PublicURL) {
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 128*1024)
		transport.ServeHTTP(c.Writer, c.Request)
	})
}

func connectorTransportAllowed(c *gin.Context, accounts *auth.Service, origin string) bool {
	if got := c.GetHeader("Origin"); got != "" && got != origin {
		transport.Fail(c, auth.ErrForbidden)
		return false
	}
	if e := accounts.Limit(c.Request.Context(), "connector-mcp:"+c.ClientIP(), 600, time.Minute); e != nil {
		transport.Fail(c, e)
		return false
	}
	return true
}

func registerConnectorManagement(r *gin.Engine, accounts *auth.Service, s *connectors.Service) {
	csrf, authenticated, _ := shared.AccountMiddleware(accounts)
	api := r.Group("/api/v1/connectors", csrf, authenticated)
	api.GET("", func(c *gin.Context) {
		rows, e := s.Connections(c.Request.Context(), c.MustGet("user").(auth.User).ID)
		if e != nil {
			connectorFail(c, e)
			return
		}
		c.JSON(200, gin.H{"connections": rows, "mcpUrl": s.Resource()})
	})
	api.DELETE("/:id", func(c *gin.Context) {
		if e := s.Revoke(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id")); e != nil {
			connectorFail(c, e)
			return
		}
		c.Status(204)
	})
	api.POST("/:id/account-access", func(c *gin.Context) {
		var in struct {
			AccountAccess *bool `json:"accountAccess"`
		}
		if !transport.Bind(c, &in) {
			return
		}
		if in.AccountAccess == nil || !*in.AccountAccess {
			connectorFail(c, connectors.ErrInvalid)
			return
		}
		if e := s.AllowAccount(c.Request.Context(), c.MustGet("user").(auth.User).ID, c.Param("id")); e != nil {
			connectorFail(c, e)
			return
		}
		c.Status(204)
	})
	api.GET("/authorization/:id", func(c *gin.Context) {
		consent, e := s.Consent(c.Request.Context(), c.Param("id"))
		if e != nil {
			connectorFail(c, e)
			return
		}
		c.JSON(200, consent)
	})
	api.POST("/authorization/:id", func(c *gin.Context) {
		var in struct {
			Approve       *bool  `json:"approve"`
			CanvasID      string `json:"canvasId"`
			AccountAccess bool   `json:"accountAccess"`
		}
		if !transport.Bind(c, &in) {
			return
		}
		if in.Approve == nil {
			connectorFail(c, connectors.ErrInvalid)
			return
		}
		target, e := s.Decide(
			c.Request.Context(),
			c.MustGet("user").(auth.User).ID,
			c.Param("id"),
			*in.Approve,
			in.CanvasID,
			in.AccountAccess,
		)
		if e != nil {
			connectorFail(c, e)
			return
		}
		c.JSON(200, gin.H{"redirectUrl": target})
	})
}

func connectorFail(c *gin.Context, e error) {
	switch {
	case errors.Is(e, connectors.ErrInvalid):
		c.AbortWithStatusJSON(400, gin.H{"error": e.Error()})
	case errors.Is(e, connectors.ErrNotFound):
		c.AbortWithStatusJSON(404, gin.H{"error": e.Error()})
	default:
		transport.Fail(c, e)
	}
}

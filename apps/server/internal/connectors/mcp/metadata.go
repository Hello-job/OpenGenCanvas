package connectormcp

import (
	"github.com/gin-gonic/gin"
	"opengencanvas.local/server/internal/connectors"
)

// RegisterMetadata publishes OAuth discovery without exposing user or token data.
func RegisterMetadata(routes gin.IRoutes, oauth *connectors.Service) {
	resourceMetadata := func(c *gin.Context) {
		c.JSON(200, gin.H{
			"resource":                 oauth.Resource(),
			"resource_name":            "OpenGenCanvas Agent",
			"authorization_servers":    []string{oauth.PublicURL},
			"scopes_supported":         []string{connectors.ReadScope, connectors.RunScope},
			"bearer_methods_supported": []string{"header"},
		})
	}
	routes.GET("/.well-known/oauth-protected-resource", resourceMetadata)
	routes.GET("/.well-known/oauth-protected-resource/api/v1/mcp", resourceMetadata)
	routes.GET("/.well-known/oauth-authorization-server", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"issuer":                   oauth.PublicURL,
			"authorization_endpoint":   oauth.PublicURL + "/api/v1/oauth/authorize",
			"token_endpoint":           oauth.PublicURL + "/api/v1/oauth/token",
			"registration_endpoint":    oauth.PublicURL + "/api/v1/oauth/register",
			"revocation_endpoint":      oauth.PublicURL + "/api/v1/oauth/revoke",
			"response_types_supported": []string{"code"},
			"grant_types_supported": []string{
				"authorization_code",
				"refresh_token",
			},
			"token_endpoint_auth_methods_supported":          []string{"none"},
			"code_challenge_methods_supported":               []string{"S256"},
			"scopes_supported":                               []string{connectors.ReadScope, connectors.RunScope},
			"authorization_response_iss_parameter_supported": true,
		})
	})
}

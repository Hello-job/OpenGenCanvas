package connectormcp

import (
	"context"
	"errors"
	"net/http"
	"strings"

	mcpauth "github.com/modelcontextprotocol/go-sdk/auth"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/connectors"
)

// NewHandler creates the authenticated MCP transport. The HTTP entry point still
// enforces Origin, request limits and the application's common error responses.
func NewHandler(delegator *connectors.Delegator) http.Handler {
	server := newServer(delegator)
	transport := mcp.NewStreamableHTTPHandler(
		func(*http.Request) *mcp.Server { return server },
		&mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true},
	)
	verify := func(ctx context.Context, raw string, _ *http.Request) (*mcpauth.TokenInfo, error) {
		grant, expires, err := delegator.OAuth.Authenticate(ctx, raw)
		if err != nil {
			if errors.Is(err, auth.ErrUnauthorized) {
				return nil, mcpauth.ErrInvalidToken
			}
			return nil, err
		}
		return &mcpauth.TokenInfo{
			UserID:     grant.ID,
			Expiration: expires,
			Scopes:     strings.Fields(grant.Scope),
			Extra:      map[string]any{"grant": grant},
		}, nil
	}
	return mcpauth.RequireBearerToken(verify, &mcpauth.RequireBearerTokenOptions{
		ResourceMetadataURL: delegator.OAuth.PublicURL +
			"/.well-known/oauth-protected-resource/api/v1/mcp",
		Scopes: []string{connectors.ReadScope},
	})(transport)
}

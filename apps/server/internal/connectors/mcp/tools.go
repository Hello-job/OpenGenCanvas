package connectormcp

import (
	"context"
	"errors"
	"opengencanvas.local/server/internal/sales"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/canvas"
	"opengencanvas.local/server/internal/connectors"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
)

func toolError(e error) (*mcp.CallToolResult, any, error) {
	code := "internal_error"
	for _, known := range []error{
		connectors.ErrInvalid, connectors.ErrNotFound, connectors.ErrGrant,
		connectors.ErrReadOnly, connectors.ErrReauthorize,
		agent.ErrInvalid, agent.ErrNotFound, agent.ErrConflict, agent.ErrBusy, agent.ErrUnavailable,
		auth.ErrForbidden, auth.ErrUnauthorized,
		models.ErrConflict, models.ErrInvalid, models.ErrNotFound,
		canvas.ErrNotFound, canvas.ErrConflict, canvas.ErrReadOnly,
		auth.ErrLimited,
		platform.ErrRate, platform.ErrQuota,
		skills.ErrNotFound, skills.ErrChanged,
	} {
		if errors.Is(e, known) {
			code = known.Error()
			break
		}
	}
	return &mcp.CallToolResult{
		IsError: true,
		Content: []mcp.Content{&mcp.TextContent{Text: code}},
	}, nil, nil
}

func registerTool[In any](
	server *mcp.Server,
	name, description string,
	write bool,
	fn func(context.Context, connectors.Grant, In) (any, error),
) {
	tool := &mcp.Tool{
		Name:        name,
		Description: description,
		Annotations: &mcp.ToolAnnotations{
			ReadOnlyHint:   !write,
			IdempotentHint: true,
		},
	}
	mcp.AddTool(server, tool, func(ctx context.Context, req *mcp.CallToolRequest, in In) (*mcp.CallToolResult, any, error) {
		if req.Extra == nil || req.Extra.TokenInfo == nil {
			return toolError(auth.ErrUnauthorized)
		}
		g, ok := req.Extra.TokenInfo.Extra["grant"].(connectors.Grant)
		if !ok {
			return toolError(auth.ErrUnauthorized)
		}
		if write && !g.CanRun() {
			return toolError(connectors.ErrReadOnly)
		}
		out, e := fn(sales.WithActor(ctx, g.UserID), g, in)
		if e != nil {
			return toolError(e)
		}
		return nil, out, nil
	})
}

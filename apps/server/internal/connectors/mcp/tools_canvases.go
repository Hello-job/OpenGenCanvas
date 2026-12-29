package connectormcp

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"opengencanvas.local/server/internal/connectors"
)

func registerCanvasTools(s *mcp.Server, d *connectors.Delegator) {
	type canvasesInput struct {
		Query  string `json:"query,omitempty"`
		Offset int    `json:"offset,omitempty"`
	}
	type contextInput struct {
		CanvasID *string `json:"canvasId,omitempty"`
		Offset   int     `json:"offset,omitempty"`
	}

	registerTool(
		s,
		"list_canvases",
		"Find authorized canvases by name (optional query), up to 50 per page. Account authorization "+
			"lists the user's own canvases; legacy canvas-limited grants list only that canvas. Use "+
			"returned IDs to select a target. Multiple matches require the user to disambiguate; never "+
			"guess.",
		false,
		func(ctx context.Context, g connectors.Grant, in canvasesInput) (any, error) {
			return d.Canvases(ctx, g, in.Query, in.Offset)
		},
	)

	registerTool(
		s,
		"get_project_context",
		"Read an authorized canvas by canvasId, at most 100 saved node summaries per page. Account "+
			"grants can select any owned canvas; omitted ID means no canvas is selected. Legacy "+
			"canvas-limited grants default to their fixed canvas. Unsaved browser drafts are not "+
			"included.",
		false,
		func(ctx context.Context, g connectors.Grant, in contextInput) (any, error) {
			return d.Context(ctx, g, in.CanvasID, in.Offset)
		},
	)
}

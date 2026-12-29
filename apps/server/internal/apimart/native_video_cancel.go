package apimart

import (
	"context"
	"net/http"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

func ValidNativeVideoCancelID(provider, id string) bool {
	switch provider {
	case "volcengine":
		return ValidTaskID(id)
	case "gemini":
		return ValidGeminiOperationID(id)
	default:
		return false
	}
}

// Cancellation only requests a state change. An independently polled terminal
// cancellation decides whether the order may be released.
func (c *Client) CancelNativeVideo(ctx context.Context, conn models.RuntimeConnection, id string) error {
	if !ValidNativeVideoCancelID(conn.Provider, id) || c.Deployment.IsPrivateTarget(conn.BaseURL) {
		return &Error{Code: "upstream_invalid_input"}
	}
	ctx = outbound.WithRequestKind(ctx, "cancel")
	if conn.Provider == "volcengine" {
		return c.request(ctx, conn, http.MethodDelete, models.ArkVideoPath+"/"+id, nil, nil)
	}
	return c.request(ctx, conn, http.MethodPost, "/"+id+":cancel", map[string]any{}, nil)
}

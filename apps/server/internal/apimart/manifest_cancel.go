package apimart

import (
	"bytes"
	"context"
	"strings"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

func ValidTaskID(id string) bool { return taskID.MatchString(id) }

func (c *Client) CancelManifest(
	ctx context.Context, conn models.RuntimeConnection, m models.Manifest, id string,
) error {
	if !m.Valid() || m.Cancel == nil || !ValidTaskID(id) || c.Deployment.IsPrivateTarget(conn.BaseURL) {
		return &Error{Code: "upstream_invalid_input"}
	}
	ctx = outbound.WithRequestKind(ctx, "cancel")
	path := strings.Replace(m.Cancel.Path, "{id}", id, 1)
	var response manifestReply
	return c.requestData(ctx, conn, m.Cancel.Method, path, bytes.NewReader([]byte("{}")), "application/json", &response)
}

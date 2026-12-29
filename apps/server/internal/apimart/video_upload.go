package apimart

import (
	"context"

	"opengencanvas.local/server/internal/models"
)

const (
	RelayVideoLimit = 50 << 20
	relayVideoPath  = "/uploads/videos?retention_days=3"
)

// Only the built-in APIMart video adapters may stage an input. The returned
// URL goes straight into the provider request and must not enter task views.
func (c *Client) UploadVideoInput(
	ctx context.Context, conn models.RuntimeConnection, data []byte, mime string, audio bool) (string, error) {
	if conn.Provider != "apimart" || !models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	upload := models.ManifestUpload{Path: relayVideoPath, Field: "file", ResultPath: "url"}
	kind := "video"
	if audio {
		if len(data) > 15<<20 {
			return "", &Error{Code: "upstream_invalid_input"}
		}
		kind = "audio"
		upload.Path = "/uploads/audios?retention_days=3"
	}
	return c.uploadReference(ctx, conn, upload, data, mime, kind)
}

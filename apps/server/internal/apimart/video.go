package apimart

import (
	"context"
	"opengencanvas.local/server/internal/models"
)

// Reviewed against APIMart's doubao-seedance-1-5-pro text-to-video contract.
// Other video adapters and reference assets are deliberately not advertised.
type VideoInput struct {
	Model       string `json:"model"`
	Prompt      string `json:"prompt"`
	AspectRatio string `json:"aspect_ratio"`
	Resolution  string `json:"resolution"`
	Duration    int    `json:"duration"`
	Audio       bool   `json:"audio"`
}

func (c *Client) SubmitVideo(ctx context.Context, conn models.RuntimeConnection, in VideoInput) (string, error) {
	if in.Model != "doubao-seedance-1-5-pro" || in.Duration < 4 || in.Duration > 12 {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	return c.submit(ctx, conn, "/videos/generations", in)
}
func (c *Client) PollVideo(ctx context.Context, conn models.RuntimeConnection, id string) (Task, error) {
	if conn.Provider == "volcengine" {
		return c.pollArkVideo(ctx, conn, id)
	}
	if conn.Provider == "gemini" {
		return c.pollGeminiVideo(ctx, conn, id)
	}
	if conn.Provider == "vidu" {
		return c.PollViduAvatar(ctx, conn, id)
	}
	if conn.Provider == "metaso" {
		return c.pollMetasoVideo(ctx, conn, id)
	}
	return c.poll(ctx, conn, id, videoResult)
}
func (c *Client) DownloadVideo(ctx context.Context, url string) ([]byte, error) {
	return c.download(ctx, url, 256*1024*1024)
}

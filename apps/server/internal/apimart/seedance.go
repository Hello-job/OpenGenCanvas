package apimart

import (
	"context"

	"opengencanvas.local/server/internal/models"
)

func seedanceBody(
	mode, draft, prompt string, params map[string]any, images, videos []string, audio string) (map[string]any, error) {
	bad := &Error{Code: "upstream_invalid_input"}
	body := map[string]any{"model": "seedance-2.5", "resolution": params["resolution"]}
	if mode == "final" {
		if draft == "" || len(images)+len(videos) != 0 || audio != "" ||
			(params["resolution"] != "1080p" && params["resolution"] != "4k") {
			return nil, bad
		}
		body["draft_task_id"] = draft
		return body, nil
	}
	if draft != "" || prompt == "" {
		return nil, bad
	}
	body["prompt"] = prompt
	body["size"] = params["ratio"]
	body["duration"] = params["duration"]
	body["generate_audio"] = params["audio"]
	if len(videos) > 0 {
		body["video_urls"] = videos
	}
	if audio != "" {
		body["audio_urls"] = []string{audio}
	}
	if len(images) > 0 {
		body["image_urls"] = images
	}
	switch mode {
	case "draft":
		if params["resolution"] != "480p" {
			return nil, bad
		}
		body["draft"] = true
	case "frames":
		if len(images) != 2 || len(videos) != 0 || audio != "" || params["ratio"] != "adaptive" {
			return nil, bad
		}
		delete(body, "image_urls")
		body["image_with_roles"] = []map[string]string{
			{"url": images[0], "role": "first_frame"},
			{"url": images[1], "role": "last_frame"}}
	case "edit", "extend":
		if len(videos) != 1 || params["ratio"] != "adaptive" {
			return nil, bad
		}
		body["omni_reference_task_type"] = mode
		if mode == "edit" {
			body["duration"] = -1
		}
	case "reference":
		body["omni_reference_task_type"] = "reference"
	case "":
		if len(videos) > 0 {
			body["omni_reference_task_type"] = "reference"
		}
	default:
		return nil, bad
	}
	return body, nil
}

func (c *Client) SubmitSeedance(
	ctx context.Context, conn models.RuntimeConnection, mode, draft, prompt string,
	params map[string]any, images, videos []string, audio string) (string, error) {
	body, err := seedanceBody(mode, draft, prompt, params, images, videos, audio)
	if err != nil {
		return "", err
	}
	return c.submit(ctx, conn, "/videos/generations", body)
}

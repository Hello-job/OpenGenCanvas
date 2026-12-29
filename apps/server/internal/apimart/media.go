package apimart

import (
	"bytes"
	"context"
	"encoding/base64"
	"mime/multipart"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

func (c *Client) SubmitMedia(ctx context.Context, conn models.RuntimeConnection, model, prompt string, parameters map[string]any, images []string, videos []string, protocol models.MediaProtocol) (string, error) {
	if protocol.NativeVideoCancellation(conn.Provider) {
		return c.submitNativeVideo(ctx, conn, model, prompt, parameters, images, videos, protocol)
	}
	if conn.Provider == "metaso" {
		return c.submitMetasoVideo(ctx, conn, model, prompt, parameters, images, videos, protocol)
	}
	// Defense in depth: paths come only from a frozen, server-owned template.
	switch protocol.Path {
	case "/images/generations", "/videos/generations", "/midjourney/generations":
	default:
		return "", &Error{Code: "upstream_invalid_input"}
	}
	if len(images) < protocol.MinImages || len(images) > protocol.MaxImages || len(videos) < protocol.MinVideos || len(videos) > protocol.MaxVideos || protocol.UnavailableReason != "" {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	body := map[string]any{"model": model, "prompt": prompt}
	for key, value := range protocol.Defaults {
		body[key] = value
	}
	for key, value := range parameters {
		target, ok := protocol.Parameters[key]
		if !ok || target == "model" || target == "prompt" {
			return "", &Error{Code: "upstream_invalid_input"}
		}
		body[target] = value
	}
	if len(images) > 0 {
		switch protocol.ImageField {
		case "image_urls":
			body["image_urls"] = images
		case "image_url":
			body["image_url"] = images[0]
		case "first_frame_image":
			body["first_frame_image"] = images[0]
		case "image_with_roles":
			role := protocol.ImageRole
			if role == "" {
				role = "reference_image"
			}
			refs := []map[string]string{}
			for _, url := range images {
				refs = append(refs, map[string]string{"url": url, "role": role})
			}
			body["image_with_roles"] = refs
		default:
			return "", &Error{Code: "upstream_invalid_input"}
		}
	}
	if len(videos) > 0 {
		switch protocol.VideoField {
		case "video_urls":
			body["video_urls"] = videos
			if protocol.ReferenceVideoTaskType == "reference" {
				body["omni_reference_task_type"] = protocol.ReferenceVideoTaskType
			}
		case "video_url":
			body["video_url"] = videos[0]
		default:
			return "", &Error{Code: "upstream_invalid_input"}
		}
	}
	return c.submit(ctx, conn, protocol.Path, body)
}

// Uploads are authenticated provider operations. Returned URLs remain in worker memory and are
// never passed back to the browser or used as outbound download URLs without validation.
func (c *Client) UploadImage(ctx context.Context, conn models.RuntimeConnection, data []byte, mime string) (string, error) {
	return c.UploadProtocolImage(ctx, conn, data, mime, nil)
}

func (c *Client) UploadProtocolImage(ctx context.Context, conn models.RuntimeConnection, data []byte, mime string,
	manifest *models.Manifest) (string, error) {
	upload := models.ManifestUpload{Path: "/uploads/images", Field: "file", ResultPath: "url"}
	if manifest != nil {
		if !manifest.Valid() || manifest.Upload == nil || c.Deployment.IsPrivateTarget(conn.BaseURL) {
			return "", &Error{Code: "upstream_invalid_input"}
		}
		upload = *manifest.Upload
	}
	return c.uploadReference(ctx, conn, upload, data, mime, "image")
}

func (c *Client) UploadManifestVideo(ctx context.Context, conn models.RuntimeConnection, data []byte, mime string,
	manifest models.Manifest) (string, error) {
	if !manifest.Valid() || manifest.VideoUpload == nil || c.Deployment.IsPrivateTarget(conn.BaseURL) {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	return c.uploadReference(ctx, conn, *manifest.VideoUpload, data, mime, "video")
}

func (c *Client) UploadManifestAudio(ctx context.Context, conn models.RuntimeConnection, data []byte, mime string,
	manifest models.Manifest) (string, error) {
	if !manifest.Valid() || manifest.AudioUpload == nil || c.Deployment.IsPrivateTarget(conn.BaseURL) {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	return c.uploadReference(ctx, conn, *manifest.AudioUpload, data, mime, "audio")
}

func (c *Client) uploadReference(ctx context.Context, conn models.RuntimeConnection, u models.ManifestUpload,
	data []byte, mime, kind string) (string, error) {
	ctx = outbound.WithRequestKind(ctx, "upload")
	extension := manifestFileExtension(mime, kind)
	limit := ManifestFileLimit
	if kind == "video" && u.Path == relayVideoPath && conn.Provider == "apimart" &&
		models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
		limit = RelayVideoLimit
	}
	if len(data) == 0 || len(data) > limit || extension == "" {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	var result manifestReply
	var err error
	switch u.Encoding {
	case "binary":
		err = c.requestData(ctx, conn, "POST", u.Path, bytes.NewReader(data), mime, &result)
	case "json-base64", "json-data-url":
		value := base64.StdEncoding.EncodeToString(data)
		if u.Encoding == "json-data-url" {
			value = "data:" + mime + ";base64," + value
		}
		err = c.request(ctx, conn, "POST", u.Path, map[string]string{u.Field: value}, &result)
	default:
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		if err = writeReferencePart(writer, u.Field, mime, extension, bytes.NewReader(data)); err != nil {
			return "", &Error{Code: "upstream_invalid_input"}
		}
		if err = writer.Close(); err != nil {
			return "", &Error{Code: "upstream_invalid_input"}
		}
		err = c.requestData(ctx, conn, "POST", u.Path, &body, writer.FormDataContentType(), &result)
	}
	if err != nil {
		return "", err
	}
	if u.ResultKind == "id" {
		id := mappedValue(result.value, u.ResultPath)
		if !taskID.MatchString(id) {
			return "", &Error{Code: "upstream_invalid_response"}
		}
		return id, nil
	}
	return uploadURL(result.value, u.ResultPath)
}

func uploadURL(result any, selector string) (string, error) {
	url := readString(result, selector)
	if _, e := outbound.ValidateURL(url); e != nil {
		return "", &Error{Code: "upstream_invalid_response"}
	}
	return url, nil
}

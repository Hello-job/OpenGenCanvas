package apimart

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

func (c *Client) testNativeVideo(ctx context.Context, conn models.RuntimeConnection) error {
	path, key := models.GeminiVideoPath+"?pageSize=1", "models"
	if conn.Provider == "volcengine" {
		path, key = models.ArkVideoPath+"?page_size=1", "items"
	}
	var result map[string]json.RawMessage
	if err := c.request(ctx, conn, http.MethodGet, path, nil, &result); err != nil {
		return err
	}
	var rows []json.RawMessage
	if json.Unmarshal(result[key], &rows) != nil || rows == nil {
		return &Error{Code: "upstream_invalid_response"}
	}
	return nil
}

func (c *Client) submitNativeVideo(ctx context.Context, conn models.RuntimeConnection, model, prompt string,
	parameters map[string]any, images, videos []string, protocol models.MediaProtocol,
) (string, error) {
	if c.Deployment.IsPrivateTarget(conn.BaseURL) || len(images) < protocol.MinImages ||
		len(images) > protocol.MaxImages || len(videos) != 0 {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	fields := make(map[string]any, len(parameters))
	for key, value := range parameters {
		target := protocol.Parameters[key]
		if target == "" {
			return "", &Error{Code: "upstream_invalid_input"}
		}
		fields[target] = value
	}
	if conn.Provider == "volcengine" {
		return c.submitArkVideo(ctx, conn, model, prompt, fields, images)
	}
	return c.submitGeminiVideo(ctx, conn, model, prompt, fields)
}

func (c *Client) submitArkVideo(ctx context.Context, conn models.RuntimeConnection, model, prompt string,
	fields map[string]any, images []string,
) (string, error) {
	content := []map[string]any{{"type": "text", "text": prompt}}
	for _, image := range images {
		content = append(content, map[string]any{
			"type": "image_url", "image_url": map[string]string{"url": image}, "role": "first_frame",
		})
	}
	fields["model"], fields["content"] = model, content
	var response struct{ ID string }
	if err := c.request(ctx, conn, http.MethodPost, models.ArkVideoPath, fields, &response); err != nil {
		return "", err
	}
	if !ValidTaskID(response.ID) {
		return "", &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	return response.ID, nil
}

func (c *Client) pollArkVideo(ctx context.Context, conn models.RuntimeConnection, id string) (Task, error) {
	if !ValidTaskID(id) {
		return Task{}, &Error{Code: "upstream_invalid_input"}
	}
	var reply struct {
		ID, Status string
		Error      json.RawMessage
		Usage      json.RawMessage
		Content    struct {
			VideoURL string `json:"video_url"`
		}
	}
	if err := c.request(ctx, conn, http.MethodGet, models.ArkVideoPath+"/"+id, nil, &reply); err != nil {
		return Task{}, err
	}
	if reply.ID != id {
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
	switch reply.Status {
	case "queued":
		return Task{Status: "queued"}, nil
	case "running", "processing", "pending":
		return Task{Status: "processing"}, nil
	case "cancelled", "canceled":
		return Task{Status: "cancelled", ErrorCode: "generation_cancelled", Usage: reply.Usage}, nil
	case "failed", "expired":
		return Task{Status: "failed", ErrorCode: taskFailureCode(reply.Error), Usage: reply.Usage,
			InputBilled: taskInputBilled(reply.Error)}, nil
	case "succeeded", "completed":
		return nativeVideoOutput(reply.Content.VideoURL, reply.Usage)
	default:
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
}

var geminiOperationID = regexp.MustCompile(`^(models/[A-Za-z0-9][A-Za-z0-9_.-]{0,119}/)?` +
	`operations/[A-Za-z0-9_-]{1,160}$`)

func ValidGeminiOperationID(id string) bool { return geminiOperationID.MatchString(id) }

func (c *Client) submitGeminiVideo(ctx context.Context, conn models.RuntimeConnection, model, prompt string,
	parameters map[string]any,
) (string, error) {
	if !models.ValidGeminiModelID(model) {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	body := map[string]any{"instances": []map[string]string{{"prompt": prompt}}, "parameters": parameters}
	var response struct{ Name string }
	path := models.GeminiVideoPath + "/" + model + ":predictLongRunning"
	if err := c.request(ctx, conn, http.MethodPost, path, body, &response); err != nil {
		return "", err
	}
	if !ValidGeminiOperationID(response.Name) ||
		strings.HasPrefix(response.Name, "models/") && !strings.HasPrefix(response.Name, "models/"+model+"/") {
		return "", &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	return response.Name, nil
}

type geminiVideoOperation struct {
	Name  string `json:"name"`
	Done  bool   `json:"done"`
	Error *struct {
		Code   int    `json:"code"`
		Status string `json:"status"`
	} `json:"error"`
	Response struct {
		GenerateVideoResponse struct {
			GeneratedSamples []geminiVideoSample `json:"generatedSamples"`
		} `json:"generateVideoResponse"`
		GeneratedVideos []geminiVideoSample `json:"generatedVideos"`
	} `json:"response"`
}

type geminiVideoSample struct {
	Video struct{ URI string } `json:"video"`
}

func (c *Client) pollGeminiVideo(ctx context.Context, conn models.RuntimeConnection, id string) (Task, error) {
	if !ValidGeminiOperationID(id) {
		return Task{}, &Error{Code: "upstream_invalid_input"}
	}
	var operation geminiVideoOperation
	if err := c.request(ctx, conn, http.MethodGet, "/"+id, nil, &operation); err != nil {
		return Task{}, err
	}
	if operation.Name != id {
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
	if !operation.Done {
		return Task{Status: "processing"}, nil
	}
	if operation.Error != nil {
		if operation.Error.Code == 1 || operation.Error.Status == "CANCELLED" {
			return Task{Status: "cancelled", ErrorCode: "generation_cancelled"}, nil
		}
		return Task{Status: "failed", ErrorCode: "upstream_generation_failed"}, nil
	}
	samples := operation.Response.GenerateVideoResponse.GeneratedSamples
	if len(samples) == 0 {
		samples = operation.Response.GeneratedVideos
	}
	if len(samples) != 1 {
		return Task{}, &Error{Code: "upstream_invalid_outputs"}
	}
	return nativeVideoOutput(samples[0].Video.URI, nil)
}

func nativeVideoOutput(raw string, usage json.RawMessage) (Task, error) {
	if _, err := outbound.ValidateURL(raw); err != nil {
		return Task{}, &Error{Code: "upstream_invalid_outputs"}
	}
	return Task{Status: "completed", Progress: 100, ImageURL: raw, Usage: usage}, nil
}

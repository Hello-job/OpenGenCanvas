package apimart

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"strconv"
	"strings"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/outbound"
)

// Metaso's H3 API has a separate create/query envelope from APIMart and MiniMax speech.
// All calls retain the shared hardened transport, encrypted task snapshot and no-POST-retry policy.
func (c *Client) submitMetasoVideo(
	ctx context.Context, conn models.RuntimeConnection, model, prompt string,
	parameters map[string]any, images, videos []string, protocol models.MediaProtocol,
) (string, error) {
	if model != "MiniMax-H3" || protocol.Path != "/video_generation" || protocol.UnavailableReason != "" ||
		strings.TrimSpace(prompt) == "" || len([]rune(prompt)) > protocol.PromptLimit ||
		len(images) > protocol.MaxImages || len(images) < protocol.MinImages || len(videos) != 0 {
		return "", &Error{Code: "upstream_invalid_input"}
	}
	content := []map[string]any{{"type": "text", "text": prompt}}
	for _, image := range images {
		content = append(content, map[string]any{
			"type": "image_url", "image_url": map[string]string{"url": image}, "role": "reference_image",
		})
	}
	body := map[string]any{"model": model, "content": content}
	for key, value := range protocol.Defaults {
		body[key] = value
	}
	for key, value := range parameters {
		target := protocol.Parameters[key]
		switch target {
		case "ratio", "resolution", "duration", "fast_mode", "context_ir_enabled":
			body[target] = value
		default:
			return "", &Error{Code: "upstream_invalid_input"}
		}
	}
	var result struct {
		ID    string       `json:"task_id"`
		Error *metasoError `json:"error"`
	}
	if err := c.request(ctx, conn, http.MethodPost, protocol.Path, body, &result); err != nil {
		return "", err
	}
	if result.Error != nil {
		problem := result.Error.problem(true)
		problem.Uncertain = problem.Uncertain || result.ID != ""
		return "", problem
	}
	if !taskID.MatchString(result.ID) {
		return "", &Error{Code: "upstream_invalid_response", Uncertain: true}
	}
	return result.ID, nil
}

type metasoError struct {
	HTTPCode string `json:"http_code"`
}

func (e metasoError) problem(post bool) *Error {
	status, err := strconv.Atoi(e.HTTPCode)
	if err != nil || status < 400 || status > 599 {
		return &Error{Code: "upstream_invalid_response", Uncertain: post}
	}
	return &Error{Code: code(status), Uncertain: post && ambiguousStatus(status)}
}

func (c *Client) pollMetasoVideo(ctx context.Context, conn models.RuntimeConnection, id string) (Task, error) {
	if !taskID.MatchString(id) {
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
	var result struct {
		Error *metasoError `json:"error"`
		Task  struct {
			ID      string          `json:"id"`
			Model   string          `json:"model"`
			Status  string          `json:"status"`
			Error   json.RawMessage `json:"error"`
			Content struct {
				URL string `json:"url"`
			} `json:"content"`
		} `json:"task"`
	}
	if err := c.request(ctx, conn, http.MethodGet, "/query/video_generation/"+id, nil, &result); err != nil {
		return Task{}, err
	}
	if result.Error != nil {
		return Task{}, result.Error.problem(false)
	}
	if result.Task.ID != id || result.Task.Model != "" && result.Task.Model != "MiniMax-H3" {
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
	switch result.Task.Status {
	case "queued", "running":
		return Task{Status: "processing"}, nil
	case "failed", "cancelled":
		return Task{Status: result.Task.Status, ErrorCode: taskFailureCode(result.Task.Error)}, nil
	case "succeeded":
		if _, err := outbound.ValidateURL(result.Task.Content.URL); err != nil {
			return Task{}, &Error{Code: "upstream_invalid_outputs"}
		}
		return Task{Status: "completed", Progress: 100, ImageURL: result.Task.Content.URL}, nil
	default:
		return Task{}, &Error{Code: "upstream_invalid_response"}
	}
}

// Balance checks authenticate without creating video tasks or exposing the account balance.
func (c *Client) testMetaso(ctx context.Context, conn models.RuntimeConnection) error {
	var result struct {
		Balance *float64     `json:"balance"`
		Error   *metasoError `json:"error"`
	}
	if err := c.request(ctx, conn, http.MethodGet, "/credits/balance", nil, &result); err != nil {
		return err
	}
	if result.Error != nil {
		return result.Error.problem(false)
	}
	if result.Balance == nil || math.IsNaN(*result.Balance) || math.IsInf(*result.Balance, 0) ||
		*result.Balance < 0 {
		return &Error{Code: "upstream_invalid_response"}
	}
	return nil
}

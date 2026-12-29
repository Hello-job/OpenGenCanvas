package apimart

import (
	"context"
	"encoding/json"
	"net/http"

	"opengencanvas.local/server/internal/models"
)

// ModelMetadata is read-only account discovery. Neither the category nor schema is permission
// to publish an unreviewed execution adapter or to forward arbitrary endpoint paths.
type ModelMetadata struct {
	ID             string   `json:"id"`
	Category       string   `json:"category"`
	CapabilityTags []string `json:"capability_tags"`
	Parameters     *struct {
		Operation     string          `json:"operation"`
		Method        string          `json:"method"`
		Endpoint      string          `json:"endpoint"`
		SchemaVersion string          `json:"schema_version"`
		InputSchema   json.RawMessage `json:"input_schema"`
	} `json:"parameters,omitempty"`
}

func (c *Client) ListModels(ctx context.Context, conn models.RuntimeConnection) ([]ModelMetadata, error) {
	var result struct {
		Success *bool           `json:"success"`
		Object  string          `json:"object"`
		Data    []ModelMetadata `json:"data"`
	}
	if err := c.request(ctx, conn, http.MethodGet, "/models?expand=parameters", nil, &result); err != nil {
		return nil, err
	}
	if result.Success != nil && !*result.Success || result.Object != "list" || result.Data == nil {
		return nil, &Error{Code: "upstream_invalid_response"}
	}
	return result.Data, nil
}

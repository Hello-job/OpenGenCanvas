package apimart

import (
	"context"
	"net/http"
	"net/url"
	"sort"
	"strings"

	"opengencanvas.local/server/internal/models"
)

// ModelIDs reads the authenticated OpenAI-compatible model directory.
func (c *Client) ModelIDs(ctx context.Context, conn models.RuntimeConnection) (map[string]bool, error) {
	rows, err := c.Directory(ctx, conn)
	if err != nil {
		return nil, err
	}
	ids := make(map[string]bool, len(rows))
	for _, id := range rows {
		ids[strings.ToLower(id)] = true
	}
	return ids, nil
}

// Directory preserves upstream identifiers for case-sensitive model selection.
func (c *Client) Directory(ctx context.Context, conn models.RuntimeConnection) ([]string, error) {
	rows, err := c.ModelDirectory(ctx, conn, false, false)
	if err != nil {
		return nil, err
	}
	ids := make([]string, len(rows))
	for i, row := range rows {
		ids[i] = row.ID
	}
	return ids, nil
}

// ModelDirectory returns an allowlisted projection of the provider's metadata for administrators.
func (c *Client) ModelDirectory(
	ctx context.Context, conn models.RuntimeConnection, gemini, expanded bool,
) ([]DirectoryModel, error) {
	if gemini {
		return c.geminiDirectory(ctx, conn)
	}
	path := "/models"
	// OpenRouter's public /models is anonymous and ignores account guardrails.
	if conn.BaseURL == "https://openrouter.ai/api/v1" {
		path = "/models/user"
	}
	if expanded && models.UsesAPIMartBilling(conn.Provider, conn.BaseURL) {
		path += "?expand=parameters"
	}
	var wire struct {
		Data    []directoryWireModel `json:"data"`
		Success *bool                `json:"success"`
	}
	if err := c.request(ctx, conn, http.MethodGet, path, nil, &wire); err != nil {
		return nil, err
	}
	if wire.Data == nil || wire.Success != nil && !*wire.Success {
		return nil, &Error{Code: "upstream_invalid_response"}
	}
	return directoryModels(wire.Data, conn)
}

func (c *Client) geminiDirectory(ctx context.Context, conn models.RuntimeConnection) ([]DirectoryModel, error) {
	base := models.GeminiBase(conn.BaseURL)
	conn.Provider, conn.BaseURL = "gemini", base
	path := "/models"
	var all []directoryWireModel
	for range 8 {
		var wire struct {
			Models []directoryWireModel `json:"models"`
			Next   string               `json:"nextPageToken"`
		}
		if err := c.request(ctx, conn, http.MethodGet, path, nil, &wire); err != nil {
			return nil, err
		}
		if wire.Models == nil || len(wire.Next) > 2048 {
			break
		}
		for i := range wire.Models {
			wire.Models[i].ID = strings.TrimPrefix(wire.Models[i].Name, "models/")
		}
		all = append(all, wire.Models...)
		if wire.Next == "" {
			return directoryModels(all, conn)
		}
		path = "/models?" + url.Values{"pageToken": {wire.Next}}.Encode()
	}
	return nil, &Error{Code: "upstream_invalid_response"}
}

func directoryModels(wire []directoryWireModel, conn models.RuntimeConnection) ([]DirectoryModel, error) {
	seen := map[string]bool{}
	rows := []DirectoryModel{}
	for _, row := range wire {
		if row.ID == "" || strings.TrimSpace(row.ID) != row.ID || len(row.ID) > 256 ||
			directoryText(row.ID, conn) != row.ID {
			return nil, &Error{Code: "upstream_invalid_response"}
		}
		if !seen[row.ID] {
			seen[row.ID] = true
			rows = append(rows, row.view(conn))
		}
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].ID < rows[j].ID })
	return rows, nil
}

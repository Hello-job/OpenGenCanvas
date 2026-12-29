package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const mcpPath = "/api/v1/mcp"

type client struct {
	origin  string
	http    *http.Client
	session *mcp.ClientSession
}

func newClient(origin string) *client {
	return &client{origin: origin, http: &http.Client{
		Timeout:       30 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (c *client) close() {
	if c.session != nil {
		c.session.Close()
		c.session = nil
	}
}

func (c *client) connect(ctx context.Context) error {
	transport := *c.http
	transport.Transport = mcpBearer{c}
	sdk := mcp.NewClient(&mcp.Implementation{Name: "opengencanvas-agent", Version: "1"}, nil)
	session, e := sdk.Connect(ctx, &mcp.StreamableClientTransport{
		Endpoint:             c.origin + mcpPath,
		HTTPClient:           &transport,
		DisableStandaloneSSE: true,
		MaxRetries:           -1,
	}, nil)
	if e != nil {
		return e
	}
	c.session = session
	return nil
}

type mcpBearer struct{ client *client }

type toolRejection struct{ tool, code string }

func (e *toolRejection) Error() string {
	if e.code == "" {
		return e.tool + " failed"
	}
	return e.tool + ": " + strconv.QuoteToGraphic(e.code)
}

func (t mcpBearer) RoundTrip(req *http.Request) (*http.Response, error) {
	c := t.client
	if req.URL.Scheme+"://"+req.URL.Host != c.origin || req.URL.Path != mcpPath {
		return nil, errors.New("unexpected OpenGenCanvas MCP endpoint")
	}
	token, e := c.accessToken(req.Context())
	if e != nil {
		return nil, e
	}
	request := req.Clone(req.Context())
	request.Header.Set("Authorization", "Bearer "+token)
	res, e := http.DefaultTransport.RoundTrip(request)
	if e == nil && res.StatusCode == http.StatusUnauthorized {
		res.Body.Close()
		return nil, fmt.Errorf("OpenGenCanvas rejected this authorization, %s", loginAgain)
	}
	return res, e
}

func (c *client) call(ctx context.Context, tool string, input any) ([]byte, error) {
	if c.session == nil {
		if e := c.connect(ctx); e != nil {
			return nil, fmt.Errorf("connect to OpenGenCanvas: %w", e)
		}
	}
	result, e := c.session.CallTool(ctx, &mcp.CallToolParams{Name: tool, Arguments: input})
	if e != nil {
		return nil, fmt.Errorf("%s: %w", tool, e)
	}
	if result.IsError {
		for _, item := range result.Content {
			if item, ok := item.(*mcp.TextContent); ok {
				return nil, &toolRejection{tool: tool, code: item.Text}
			}
		}
		return nil, &toolRejection{tool: tool}
	}
	if result.StructuredContent == nil {
		return nil, fmt.Errorf("%s returned no structured result", tool)
	}
	return json.Marshal(result.StructuredContent)
}

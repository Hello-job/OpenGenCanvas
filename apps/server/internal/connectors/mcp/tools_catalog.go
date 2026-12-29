package connectormcp

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/connectors"
)

func registerCatalogTools(s *mcp.Server, d *connectors.Delegator) {
	registerTool(
		s,
		"list_agent_capabilities",
		"List enabled Agent models, optional creative skills and media models. Reading this catalog "+
			"never creates a generation.",
		false,
		func(ctx context.Context, g connectors.Grant, _ struct{}) (any, error) {
			chat, e := d.Agent.Models.PublicAgentChat(ctx)
			if e != nil {
				return nil, e
			}
			rows, e := (&skills.PresentationService{DB: d.OAuth.DB.ORM}).Catalog(ctx)
			if e != nil {
				return nil, e
			}
			public := []skills.DisplaySkill{}
			for _, row := range rows {
				public = append(public, row.DisplaySkill)
			}
			media, e := d.Agent.Models.AgentMediaCatalog(ctx)
			if g.AccountAccess || g.CanvasID != nil {
				media, e = d.Agent.Models.Public(ctx)
			}
			if e != nil {
				return nil, e
			}
			if d.Agent.Media == nil || d.Agent.Media.Queue == nil {
				for i := range media {
					media[i].CanGenerate = false
				}
			}
			return map[string]any{
				"models":                  chat,
				"skills":                  public,
				"mediaModels":             media,
				"canvasId":                g.CanvasID,
				"accountAccess":           g.AccountAccess,
				"available":               d.Agent.Available(),
				"permissionMode":          "automatic",
				"reauthorizationRequired": g.CanRun() && !g.AutomaticExecution,
				"runEventStream":          true,
			}, nil
		},
	)
}

package connectormcp

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/connectors"
)

func registerRunTools(s *mcp.Server, d *connectors.Delegator) {
	type runInput struct {
		RunID     string `json:"runId,omitempty"`
		RequestID string `json:"requestId,omitempty"`
	}
	type answerInput struct {
		InteractionID    string         `json:"interactionId"`
		RequestID        string         `json:"requestId"`
		ExpectedRevision int64          `json:"expectedRevision"`
		Answers          []agent.Answer `json:"answers"`
	}
	type stopInput struct {
		RunID string `json:"runId"`
	}
	type artifactInput struct {
		ArtifactID string `json:"artifactId"`
	}
	type sessionsInput struct {
		After string `json:"after,omitempty"`
	}

	registerTool(
		s,
		"start_agent_run",
		"Delegate a user-requested task to OpenGenCanvas Agent, or continue this connection's session. "+
			"Select canvasId from list_canvases; account grants may change target on each turn without "+
			"reconnecting. Omission inherits the session's canvas (new sessions default to standalone); "+
			"an empty string explicitly selects standalone. Each accepted run freezes its canvas. Returns "+
			"a durable run, not completion. Use current model/skill revisions and a UUID requestId. Reuse "+
			"the SAME requestId and body after timeout. Requested canvas edits and selected media execute "+
			"within the frozen budget without website approval. Old manual grants must reconnect before "+
			"new execution.",
		true,
		func(ctx context.Context, g connectors.Grant, in connectors.StartInput) (any, error) {
			return d.Start(ctx, g, in)
		},
	)

	registerTool(
		s,
		"get_agent_run",
		"Read progress, public text, pending questions, artifact IDs and next action for this "+
			"connection's run. Supply exactly one of runId or the original requestId to recover a lost "+
			"submission response. No generation or resubmission is performed.",
		false,
		func(ctx context.Context, g connectors.Grant, in runInput) (any, error) {
			if (in.RunID == "") == (in.RequestID == "") {
				return nil, connectors.ErrInvalid
			}
			id := in.RunID
			if in.RequestID != "" {
				id = in.RequestID
			}
			return d.Result(ctx, g, id, in.RequestID != "")
		},
	)

	registerTool(
		s,
		"answer_agent_question",
		"Submit the user's actual answers to pending questions in this connection's run. Never invent "+
			"an answer. Requires the interaction revision and a stable UUID requestId; resumes the "+
			"original run without creating a new user message. Does not approve paid generation.",
		true,
		func(ctx context.Context, g connectors.Grant, in answerInput) (any, error) {
			return d.Answer(ctx, g, in.InteractionID, agent.InteractionResponse{
				RequestID:        in.RequestID,
				ExpectedRevision: in.ExpectedRevision,
				Answers:          in.Answers,
			})
		},
	)

	registerTool(
		s,
		"stop_agent_run",
		"Request stopping this connection's run. Already accepted media tasks may continue "+
			"independently; stopping never refunds or resubmits generation.",
		true,
		func(ctx context.Context, g connectors.Grant, in stopInput) (any, error) {
			return d.Stop(ctx, g, in.RunID)
		},
	)

	registerTool(
		s,
		"get_agent_artifact",
		"Read a saved creative artifact from a session created by this connection. A saved draft does "+
			"not imply any media was generated or any canvas change saved.",
		false,
		func(ctx context.Context, g connectors.Grant, in artifactInput) (any, error) {
			return d.Artifact(ctx, g, in.ArtifactID)
		},
	)

	registerTool(
		s,
		"list_agent_sessions",
		"Recover sessions created by this authorization only, with up to 50 sessions per page. Pass "+
			"the last returned id as after for the next page.",
		false,
		func(ctx context.Context, g connectors.Grant, in sessionsInput) (any, error) {
			rows, e := d.Sessions(ctx, g, in.After)
			return map[string]any{"sessions": rows}, e
		},
	)
}

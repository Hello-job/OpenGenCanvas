package connectorsapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/connectors"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func registerRunStream(r *gin.Engine, accounts *auth.Service, d *connectors.Delegator) {
	signals := agent.NewRunSignals(d.Agent.DB)
	r.GET("/api/v1/connectors/runs/:requestId/stream", func(c *gin.Context) {
		if connectorTransportAllowed(c, accounts, d.OAuth.PublicURL) {
			streamConnectorRun(c, d, signals)
		}
	})
}

func streamConnectorRun(c *gin.Context, d *connectors.Delegator, signals *agent.RunSignals) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 9*time.Minute)
	defer cancel()
	fields := strings.Fields(c.GetHeader("Authorization"))
	if len(fields) != 2 || !strings.EqualFold(fields[0], "Bearer") {
		c.Header("WWW-Authenticate", "Bearer")
		transport.Fail(c, auth.ErrUnauthorized)
		return
	}
	grant, e := streamGrant(ctx, d.OAuth, fields[1])
	if e != nil {
		c.Header("WWW-Authenticate", "Bearer")
		transport.Fail(c, e)
		return
	}
	var after int64
	if value := c.GetHeader("Last-Event-ID"); value != "" {
		after, e = strconv.ParseInt(value, 10, 64)
		if e != nil || after < 0 {
			connectorFail(c, connectors.ErrInvalid)
			return
		}
	}
	runID, remaining, e := d.TextStream(ctx, grant, c.Param("requestId"), after)
	if e != nil {
		connectorFail(c, e)
		return
	}
	updates, unsubscribe := signals.Subscribe(runID)
	defer unsubscribe()
	page, e := d.Agent.Events(ctx, grant.UserID, runID, after, 100)
	if e != nil {
		shared.AgentError(c, e)
		return
	}
	c.Header("Content-Type", "text/event-stream; charset=utf-8")
	c.Header("Cache-Control", "no-store")
	c.Header("X-Accel-Buffering", "no")
	if _, e := io.WriteString(c.Writer, ": connected\n\n"); e != nil {
		return
	}
	c.Writer.Flush()
	s := runStream{service: d, runID: runID, grant: grant, token: fields[1], out: c.Writer, remaining: remaining}
	s.serve(ctx, updates, page)
}

func streamGrant(ctx context.Context, oauth *connectors.Service, token string) (connectors.Grant, error) {
	grant, _, e := oauth.Authenticate(ctx, token)
	if e != nil {
		return grant, e
	}
	if !slices.Contains(strings.Fields(grant.Scope), connectors.ReadScope) {
		return grant, auth.ErrForbidden
	}
	return grant, nil
}

type runStream struct {
	service   *connectors.Delegator
	runID     string
	grant     connectors.Grant
	token     string
	out       gin.ResponseWriter
	remaining int
}

func (s *runStream) serve(ctx context.Context, updates <-chan struct{}, page agent.EventPage) {
	heartbeat := time.NewTicker(10 * time.Second)
	defer heartbeat.Stop()
	for {
		if !s.authorized(ctx) || s.writePage(page) {
			return
		}
		if !page.HasMore && !s.wait(ctx, updates, heartbeat.C) {
			return
		}
		next, e := s.service.Agent.Events(ctx, s.grant.UserID, s.runID, page.NextCursor, 100)
		if e != nil {
			return
		}
		page = next
	}
}

func (s *runStream) authorized(ctx context.Context) bool {
	current, e := streamGrant(ctx, s.service.OAuth, s.token)
	if e == nil && current.ID == s.grant.ID {
		return true
	}
	if ctx.Err() == nil {
		io.WriteString(s.out, "event: auth_expired\ndata: {}\n\n")
		s.out.Flush()
	}
	return false
}

func (s *runStream) wait(ctx context.Context, updates <-chan struct{}, heartbeat <-chan time.Time) bool {
	for {
		select {
		case <-ctx.Done():
			return false
		case <-updates:
			return true
		case <-heartbeat:
			if !s.authorized(ctx) {
				return false
			}
			if _, e := io.WriteString(s.out, ": heartbeat\n\n"); e != nil {
				return false
			}
			s.out.Flush()
		}
	}
}

// writePage returns true at a durable pause or terminal state, after draining
// the text events for that state. A prior pause in the replay doesn't end it.
func (s *runStream) writePage(page agent.EventPage) bool {
	for _, event := range page.Events {
		if event.Type != "message_delta" || s.remaining == 0 || event.Payload.TextDelta == "" {
			continue
		}
		text := event.Payload.TextDelta
		if len(text) > s.remaining {
			text = connectors.RunTextPrefix(text, s.remaining)
			s.remaining = 0
		} else {
			s.remaining -= len(text)
		}
		if text != "" && writeRunEvent(s.out, "text_delta", event.Sequence, text) != nil {
			return true
		}
	}
	if !page.HasMore && settledRunStatus(page.RunStatus) {
		writeRunEvent(s.out, "settled", page.LatestCursor, page.RunStatus)
		s.out.Flush()
		return true
	}
	if len(page.Events) > 0 {
		s.out.Flush()
	}
	return false
}

func settledRunStatus(status string) bool {
	return status != "queued" && status != "running" && status != "waiting_external"
}

func writeRunEvent(out io.Writer, kind string, id int64, body string) error {
	data, e := json.Marshal(body)
	if e != nil {
		return e
	}
	_, e = fmt.Fprintf(out, "id: %d\nevent: %s\ndata: %s\n\n", id, kind, data)
	return e
}

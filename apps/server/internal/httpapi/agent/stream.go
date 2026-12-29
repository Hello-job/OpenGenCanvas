package agentapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
)

func streamAgentSession(c *gin.Context, accounts *auth.Service, s *agent.Service) {
	userID := c.MustGet("user").(auth.User).ID
	after := int64(0)
	cursor := c.GetHeader("Last-Event-ID")
	if cursor == "" {
		cursor = c.Query("after")
	}
	if cursor != "" {
		var e error
		after, e = strconv.ParseInt(cursor, 10, 64)
		if e != nil || after < 0 {
			shared.AgentError(c, agent.ErrInvalid)
			return
		}
	}
	page, e := s.SessionEvents(c.Request.Context(), userID, c.Param("id"), after, 100)
	reset := errors.Is(e, agent.ErrConflict)
	if reset {
		after = 0
		page, e = s.SessionEvents(c.Request.Context(), userID, c.Param("id"), after, 100)
	}
	if e != nil {
		shared.AgentError(c, e)
		return
	}
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-store")
	c.Header("X-Accel-Buffering", "no")
	if reset {
		if _, e := fmt.Fprint(c.Writer, "event: reset\ndata: {}\n\n"); e != nil {
			return
		}
	}
	if _, e := fmt.Fprint(c.Writer, ": connected\n\n"); e != nil {
		return
	}
	c.Writer.Flush()
	raw, _ := c.Cookie(transport.SessionCookie)
	ticker := time.NewTicker(250 * time.Millisecond)
	defer ticker.Stop()
	expiry := time.NewTimer(9 * time.Minute)
	defer expiry.Stop()
	lastAuth, lastHeartbeat := time.Now(), time.Now()
	for {
		if time.Since(lastAuth) >= time.Second {
			if _, e := accounts.Authenticate(c.Request.Context(), raw); e != nil {
				fmt.Fprint(c.Writer, "event: auth_expired\ndata: {}\n\n")
				c.Writer.Flush()
				return
			}
			lastAuth = time.Now()
		}
		for _, event := range page.Events {
			data, err := json.Marshal(event)
			if err != nil {
				return
			}
			if _, err = fmt.Fprintf(c.Writer, "id: %d\nevent: agent_event\ndata: %s\n\n", event.SessionSequence, data); err != nil {
				return
			}
			after = event.SessionSequence
		}
		if len(page.Events) > 0 {
			c.Writer.Flush()
		}
		if page.HasMore {
			page, e = s.SessionEvents(c.Request.Context(), userID, c.Param("id"), after, 100)
			if e != nil {
				return
			}
			continue
		}
		select {
		case <-c.Request.Context().Done():
			return
		case <-expiry.C:
			return
		case <-ticker.C:
		}
		if time.Since(lastHeartbeat) >= 10*time.Second {
			if _, e := fmt.Fprint(c.Writer, ": heartbeat\n\n"); e != nil {
				return
			}
			c.Writer.Flush()
			lastHeartbeat = time.Now()
		}
		page, e = s.SessionEvents(c.Request.Context(), userID, c.Param("id"), after, 100)
		if e != nil {
			fmt.Fprint(c.Writer, "event: reset\ndata: {}\n\n")
			c.Writer.Flush()
			return
		}
	}
}

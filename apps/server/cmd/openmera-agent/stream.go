package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const streamIdleTimeout = 30 * time.Second

func (c *client) followRun(ctx context.Context, requestID string, cursor *int64, onText func(string) error) error {
	if !uuidPattern.MatchString(requestID) {
		return errors.New("invalid request ID for response stream")
	}
	failures := 0
	for {
		before, started := *cursor, time.Now()
		retry, e := c.receiveRunStream(ctx, requestID, cursor, onText)
		if e == nil || !retry {
			return e
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if *cursor > before || time.Since(started) >= 10*time.Second {
			failures = 0
		}
		failures++
		if failures > 3 {
			return fmt.Errorf("OpenGenCanvas response stream disconnected: %w", e)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Duration(failures) * 250 * time.Millisecond):
		}
	}
}

func (c *client) receiveRunStream(
	ctx context.Context, requestID string, cursor *int64, onText func(string) error,
) (bool, error) {
	token, e := c.accessToken(ctx)
	if e != nil {
		return false, e
	}
	streamCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	idle := time.AfterFunc(streamIdleTimeout, cancel)
	defer idle.Stop()
	endpoint := c.origin + "/api/v1/connectors/runs/" + requestID + "/stream"
	req, e := http.NewRequestWithContext(streamCtx, http.MethodGet, endpoint, nil)
	if e != nil {
		return false, e
	}
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("Authorization", "Bearer "+token)
	if *cursor > 0 {
		req.Header.Set("Last-Event-ID", strconv.FormatInt(*cursor, 10))
	}
	streamHTTP := *c.http
	streamHTTP.Timeout = 0
	res, e := streamHTTP.Do(req)
	if e != nil {
		return true, e
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusUnauthorized {
		return false, fmt.Errorf("OpenGenCanvas rejected this authorization, %s", loginAgain)
	}
	if res.StatusCode == http.StatusNotFound {
		return false, errors.New("response stream not found (HTTP 404), check server version and authorization")
	}
	if res.StatusCode != http.StatusOK {
		retry := res.StatusCode >= http.StatusInternalServerError
		return retry, fmt.Errorf("response stream returned HTTP %d", res.StatusCode)
	}
	contentType, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if contentType != "text/event-stream" {
		return false, errors.New("OpenGenCanvas did not return an event stream, check the server version and proxy")
	}
	idle.Reset(streamIdleTimeout)
	return readRunStream(res.Body, cursor, onText, func() { idle.Reset(streamIdleTimeout) })
}

func readRunStream(in io.Reader, cursor *int64, onText func(string) error, keepAlive func()) (bool, error) {
	scanner := bufio.NewScanner(in)
	// JSON escaping can expand a frame beyond its 64 KiB public text budget.
	scanner.Buffer(make([]byte, 4096), 512*1024)
	var frame runStreamFrame
	for scanner.Scan() {
		keepAlive()
		line := scanner.Text()
		if line != "" {
			frame.field(line)
			continue
		}
		if frame.kind == "auth_expired" {
			return true, errors.New("OpenGenCanvas response stream authorization expired")
		}
		settled, e := frame.apply(cursor, onText)
		if e != nil || settled {
			return false, e
		}
		frame = runStreamFrame{}
	}
	if e := scanner.Err(); e != nil {
		return true, e
	}
	return true, io.ErrUnexpectedEOF
}

type runStreamFrame struct {
	kind string
	id   string
	data string
}

func (f *runStreamFrame) field(line string) {
	key, value, _ := strings.Cut(line, ":")
	value = strings.TrimPrefix(value, " ")
	switch key {
	case "event":
		f.kind = value
	case "id":
		f.id = value
	case "data":
		f.data = value
	}
}

func (f runStreamFrame) apply(cursor *int64, onText func(string) error) (bool, error) {
	if f.kind != "text_delta" && f.kind != "settled" {
		return false, nil
	}
	id, e := strconv.ParseInt(f.id, 10, 64)
	if e != nil || id < 0 {
		return false, errors.New("invalid response stream cursor")
	}
	if f.kind == "settled" {
		*cursor = max(*cursor, id)
		return true, nil
	}
	if id <= *cursor {
		return false, nil
	}
	var text string
	if e := json.Unmarshal([]byte(f.data), &text); e != nil {
		return false, fmt.Errorf("invalid response stream text: %w", e)
	}
	if e := onText(text); e != nil {
		return false, e
	}
	*cursor = id
	return false, nil
}

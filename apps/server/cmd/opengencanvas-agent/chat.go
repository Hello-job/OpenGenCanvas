package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"unicode"
)

const chatHelp = `Type a message and press Enter.
/new     Start a separate conversation
/status  Check the current run
/stop    Stop the current run
/exit    Return to your shell

Answer a question with an option number, comma-separated numbers for multi-select, or text when allowed.
Use /text followed by your answer to enter a custom answer that looks like an option number.`

type chatRun struct {
	Run struct {
		ID        string `json:"id"`
		SessionID string `json:"sessionId"`
		ModelID   string `json:"modelId"`
		Turn      int64  `json:"turn"`
		Status    string `json:"status"`
		ErrorCode string `json:"errorCode"`
	} `json:"run"`
	SessionRevision  int64             `json:"sessionRevision"`
	Text             []string          `json:"text"`
	TextTruncated    bool              `json:"textTruncated"`
	Interactions     []chatInteraction `json:"interactions"`
	OpenURL          string            `json:"openUrl"`
	RequiresOpenPage bool              `json:"requiresOpenPage"`
	Artifacts        []struct {
		ID    string `json:"id"`
		Title string `json:"title"`
	} `json:"artifacts"`
}

func (r chatRun) question() *chatInteraction {
	if r.Run.Status != "waiting_input" {
		return nil
	}
	for i := range r.Interactions {
		item := &r.Interactions[i]
		if item.Kind == "question" && item.Status == "pending" && len(item.Questions) > 0 {
			return item
		}
	}
	return nil
}

type conversation struct {
	client     *client
	out        io.Writer
	last       chatRun
	output     chatOutput
	requestID  string
	cursor     int64
	syncNeeded bool
	answers    []chatAnswer
}

func (c *client) chat(ctx context.Context, in io.Reader, out io.Writer) error {
	if _, e := fmt.Fprintln(out, "OpenGenCanvas Agent  ·  /help"); e != nil {
		return e
	}
	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 4096), maxPromptBytes+3)
	chat := conversation{client: c, out: out}
	for {
		question := chat.last.question()
		if question != nil && !chat.syncNeeded {
			showChatQuestion(out, question.Questions[len(chat.answers)])
		}
		if _, e := fmt.Fprint(out, "> "); e != nil {
			return e
		}
		line, e := readChatLine(ctx, scanner)
		if errors.Is(e, io.EOF) {
			_, e := fmt.Fprintln(out)
			return e
		}
		if e != nil {
			return e
		}
		line = strings.TrimSpace(line)
		if line == "/exit" {
			return nil
		}
		if e := chat.handle(ctx, line, question); e != nil {
			fmt.Fprintln(out, terminalText(e.Error()))
			if ctx.Err() != nil {
				return ctx.Err()
			}
		}
	}
}

func readChatLine(ctx context.Context, scanner *bufio.Scanner) (string, error) {
	done := make(chan struct{})
	var line string
	var err error
	go func() {
		defer close(done)
		if scanner.Scan() {
			line = scanner.Text()
			return
		}
		err = scanner.Err()
		if err == nil {
			err = io.EOF
		}
	}()
	select {
	case <-done:
		return line, err
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func (s *conversation) handle(ctx context.Context, input string, question *chatInteraction) error {
	switch input {
	case "":
		return nil
	case "/help":
		fmt.Fprintln(s.out, chatHelp)
		return nil
	case "/new":
		*s = conversation{client: s.client, out: s.out}
		fmt.Fprintln(s.out, "New conversation.")
		return nil
	case "/status":
		return s.refresh(ctx, true)
	case "/stop":
		return s.stop(ctx)
	}
	if s.syncNeeded {
		return errors.New("use /status to check the previous request or /new to start a separate conversation")
	}
	if question != nil {
		return s.answer(ctx, *question, input)
	}
	if s.last.Run.Status == "waiting_input" || s.last.Run.Status == "waiting_approval" || s.last.RequiresOpenPage {
		return errors.New("the current run is waiting for action, use /status to check it or /new for a separate chat")
	}
	if strings.HasPrefix(input, "/") {
		return errors.New("unknown command, see /help")
	}
	return s.submit(ctx, input)
}

func (s *conversation) submit(ctx context.Context, prompt string) error {
	if len(prompt) > maxPromptBytes {
		return fmt.Errorf("message exceeds %d bytes", maxPromptBytes)
	}
	last := s.last.Run
	if last.SessionID != "" && s.last.SessionRevision != last.Turn {
		return errors.New("this conversation already advanced elsewhere, use /new to open a separate conversation")
	}
	catalog, e := s.client.fetchCatalog(ctx)
	if e != nil {
		s.client.close()
		return e
	}
	if !catalog.RunEventStream {
		return errors.New("update the OpenGenCanvas server to enable streaming for interactive runs")
	}
	model, e := catalog.selectModel(last.ModelID)
	if e != nil {
		return e
	}
	id := newRequestID()
	input := newRunInput(prompt, id, model, last.SessionID, last.Turn)
	fmt.Fprintln(s.out, "Working…")
	_, e = s.client.call(ctx, startTool, input)
	var rejected *toolRejection
	if errors.As(e, &rejected) {
		return e
	}
	s.requestID = id
	s.cursor = 0
	if e != nil {
		return s.recoveryError(e)
	}
	return s.refresh(ctx, false)
}

func (s *conversation) refresh(ctx context.Context, showStatus bool) error {
	if s.requestID == "" {
		fmt.Fprintln(s.out, "No run in this conversation yet.")
		return nil
	}
	if e := s.client.followRun(ctx, s.requestID, &s.cursor, func(text string) error {
		return s.output.delta(s.out, s.requestID, text)
	}); e != nil {
		return s.recoveryError(e)
	}
	raw, e := s.client.call(ctx, statusTool, map[string]string{"requestId": s.requestID})
	if e != nil {
		return s.recoveryError(e)
	}
	var result chatRun
	if e := json.Unmarshal(raw, &result); e != nil {
		return s.recoveryError(e)
	}
	if result.Run.ID == "" || result.Run.SessionID == "" || result.Run.Status == "" {
		return s.recoveryError(errors.New("OpenGenCanvas returned an incomplete run"))
	}
	if e := s.output.reconcile(s.out, s.requestID, result.Text); e != nil {
		return s.recoveryError(e)
	}
	if e := s.output.finishLine(s.out); e != nil {
		return e
	}
	s.showResult(result, showStatus)
	s.last = result
	s.syncNeeded = false
	s.answers = nil
	return nil
}

func (s *conversation) recoveryError(e error) error {
	s.syncNeeded = true
	s.client.close()
	e = errors.Join(e, s.output.finishLine(s.out))
	return fmt.Errorf("%w\nCheck with /status or opengencanvas-agent status --request-id %s", e, s.requestID)
}

func (s *conversation) showResult(result chatRun, showStatus bool) {
	sameRun := result.Run.ID == s.last.Run.ID
	if result.TextTruncated && (!sameRun || !s.last.TextTruncated) {
		fmt.Fprintln(s.out, "Response truncated.")
	}
	for _, artifact := range result.Artifacts {
		if !sameRun || showStatus || result.Run.Status != s.last.Run.Status {
			fmt.Fprintf(s.out, "Artifact %s — %s\n", terminalText(artifact.Title), terminalText(artifact.ID))
		}
	}
	if showStatus || result.Run.Status != "succeeded" && result.question() == nil {
		fmt.Fprintln(s.out, terminalText(strings.TrimSpace(result.Run.Status+" "+result.Run.ErrorCode)))
	}
	if (showStatus || result.RequiresOpenPage || result.Run.Status == "waiting_approval") && result.OpenURL != "" {
		fmt.Fprintln(s.out, terminalText(result.OpenURL))
	}
}

func (s *conversation) stop(ctx context.Context) error {
	if s.syncNeeded || s.last.Run.ID == "" {
		return errors.New("use /status to identify the current run first")
	}
	if _, e := s.client.call(ctx, "stop_agent_run", map[string]string{"runId": s.last.Run.ID}); e != nil {
		return s.recoveryError(e)
	}
	return s.refresh(ctx, true)
}

func terminalText(text string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsControl(r) && r != '\n' && r != '\t' {
			return -1
		}
		return r
	}, text)
}

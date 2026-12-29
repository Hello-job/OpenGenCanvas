package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"
)

const catalogTool = "list_agent_capabilities"
const statusTool = "get_agent_run"
const startTool = "start_agent_run"
const answerTool = "answer_agent_question"
const maxPromptBytes = 32768

var uuidPattern = regexp.MustCompile(`(?i)^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)

func (c *client) runCommand(
	ctx context.Context, f *flag.FlagSet, args []string, in io.Reader, out, diag io.Writer,
) error {
	var raw []byte
	var e error
	switch f.Name() {
	case "run":
		return c.submit(ctx, f, args, in, out, diag)
	case "status":
		return c.status(ctx, f, args, out)
	case "answer":
		return c.answer(ctx, f, args, in, out, diag)
	default:
		raw, e = c.simpleCommand(ctx, f, args)
	}
	if e != nil {
		return e
	}
	return printJSON(out, raw)
}

func (c *client) answer(ctx context.Context, f *flag.FlagSet, args []string, in io.Reader, out, diag io.Writer) error {
	if _, e := parseArgs(f, args, 0); e != nil {
		return e
	}
	input, requestID, e := readToolInput(in)
	if e != nil {
		return e
	}
	if _, e := fmt.Fprintln(diag, "requestId="+requestID); e != nil {
		return e
	}
	raw, e := c.call(ctx, answerTool, input)
	if e != nil {
		return e
	}
	return printJSON(out, raw)
}

func (c *client) simpleCommand(ctx context.Context, f *flag.FlagSet, args []string) ([]byte, error) {
	type invocation struct{ tool, idKey string }
	commands := map[string]invocation{
		"models":   {tool: catalogTool},
		"canvases": {tool: "list_canvases"},
		"sessions": {tool: "list_agent_sessions"},
		"stop":     {tool: "stop_agent_run", idKey: "runId"},
		"artifact": {tool: "get_agent_artifact", idKey: "artifactId"},
	}
	cmd, ok := commands[f.Name()]
	if !ok {
		return nil, fmt.Errorf("unknown command %q. See opengencanvas-agent --help", f.Name())
	}
	var query, after string
	var offset int
	switch f.Name() {
	case "canvases":
		f.StringVar(&query, "query", "", "filter by canvas name")
		f.IntVar(&offset, "offset", 0, "start at this offset")
	case "sessions":
		f.StringVar(&after, "after", "", "start after this session ID")
	}
	count := 0
	if cmd.idKey != "" {
		count = 1
	}
	params, e := parseArgs(f, args, count)
	if e != nil {
		return nil, e
	}
	input := map[string]any{}
	switch f.Name() {
	case "canvases":
		input["query"], input["offset"] = query, offset
	case "sessions":
		input["after"] = after
	}
	if count == 1 {
		input[cmd.idKey] = params[0]
	}
	return c.call(ctx, cmd.tool, input)
}

type runFlags struct {
	wait, jsonInput                            bool
	requestID, modelID, modelRevision, session string
	revision                                   int64
	canvas                                     string
}

func (c *client) submit(ctx context.Context, f *flag.FlagSet, args []string, in io.Reader, out, diag io.Writer) error {
	var flags runFlags
	f.BoolVar(&flags.wait, "wait", false, "wait for a final result or a request for input")
	f.BoolVar(&flags.jsonInput, "input", false, "read the full start_agent_run JSON input from stdin")
	f.StringVar(&flags.requestID, "request-id", "", "UUID for an explicit submission or replay")
	f.StringVar(&flags.modelID, "model", "", "Agent model ID (defaults to the first enabled model)")
	f.StringVar(&flags.modelRevision, "model-revision", "", "pin the model revision reported by models")
	f.StringVar(&flags.session, "session", "", "continue this session ID")
	f.Int64Var(&flags.revision, "revision", -1, "expected session revision (required with --session)")
	f.StringVar(&flags.canvas, "canvas", "", "target canvas ID (an empty value starts a standalone turn)")
	if e := f.Parse(args); e != nil {
		return e
	}
	input, e := c.startInput(ctx, f, flags, in)
	if e != nil {
		return e
	}
	requestID, _ := input["requestId"].(string)
	if _, e := fmt.Fprintln(diag, "requestId="+requestID); e != nil {
		return e
	}
	if !flags.jsonInput {
		_, e := fmt.Fprintf(diag, "model=%s modelRevision=%s\n", input["modelId"], input["modelRevision"])
		if e != nil {
			return e
		}
	}
	raw, e := c.call(ctx, startTool, input)
	if e != nil {
		return e
	}
	if !flags.wait {
		return printJSON(out, raw)
	}
	return c.readRun(ctx, map[string]string{"requestId": requestID}, true, out)
}

func (c *client) startInput(
	ctx context.Context, f *flag.FlagSet, flags runFlags, in io.Reader,
) (map[string]any, error) {
	if flags.jsonInput {
		allowedFlags := 1
		if flagPresent(f, "wait") {
			allowedFlags++
		}
		if f.NArg() != 0 || f.NFlag() > allowedFlags {
			return nil, errors.New("--input takes a JSON request on stdin and can only be combined with --wait")
		}
		input, _, e := readToolInput(in)
		return input, e
	}
	if f.NArg() != 1 {
		return nil, errors.New("run expects a quoted prompt, '-' for stdin, or --input for JSON")
	}
	prompt := f.Arg(0)
	if prompt == "-" {
		data, e := io.ReadAll(io.LimitReader(in, maxPromptBytes+1))
		if e != nil {
			return nil, e
		}
		prompt = string(data)
	}
	if len(prompt) > maxPromptBytes || strings.TrimSpace(prompt) == "" {
		return nil, errors.New("prompt must contain 1 to 32768 bytes of text")
	}
	if e := flags.validate(); e != nil {
		return nil, e
	}
	if flags.requestID == "" {
		flags.requestID = newRequestID()
	}
	model, e := c.selectModel(ctx, flags.modelID, flags.modelRevision)
	if e != nil {
		return nil, e
	}
	input := newRunInput(prompt, flags.requestID, model, flags.session, max(0, flags.revision))
	if flagPresent(f, "canvas") {
		input["canvasId"] = flags.canvas
	}
	return input, nil
}

func newRunInput(prompt, requestID string, model catalogModel, sessionID string, revision int64) map[string]any {
	input := map[string]any{
		"text": prompt, "requestId": requestID, "modelId": model.ID, "modelRevision": model.Revision,
		"expectedRevision": revision,
	}
	if sessionID != "" {
		input["sessionId"] = sessionID
	}
	return input
}

func (f runFlags) validate() error {
	if f.requestID != "" {
		if !uuidPattern.MatchString(f.requestID) {
			return errors.New("--request-id must be a UUID")
		}
		if f.modelID == "" || f.modelRevision == "" {
			return errors.New("--request-id requires both --model and --model-revision to pin the request")
		}
	}
	if f.modelRevision != "" && f.modelID == "" {
		return errors.New("--model-revision requires --model")
	}
	if (f.session == "" && f.revision != -1) || (f.session != "" && f.revision < 0) {
		return errors.New("--session and a nonnegative --revision must be supplied together")
	}
	return nil
}

type catalogModel struct {
	ID       string `json:"id"`
	Revision string `json:"revision"`
}

type agentCatalog struct {
	Models         []catalogModel `json:"models"`
	RunEventStream bool           `json:"runEventStream"`
}

func (c *client) selectModel(ctx context.Context, id, revision string) (catalogModel, error) {
	if revision != "" {
		return catalogModel{ID: id, Revision: revision}, nil
	}
	catalog, e := c.fetchCatalog(ctx)
	if e != nil {
		return catalogModel{}, e
	}
	return catalog.selectModel(id)
}

func (c *client) fetchCatalog(ctx context.Context) (agentCatalog, error) {
	var catalog agentCatalog
	raw, e := c.call(ctx, catalogTool, struct{}{})
	if e != nil {
		return catalog, e
	}
	e = json.Unmarshal(raw, &catalog)
	return catalog, e
}

func (catalog agentCatalog) selectModel(id string) (catalogModel, error) {
	for _, model := range catalog.Models {
		if model.ID != "" && model.Revision != "" && (id == "" || id == model.ID) {
			return model, nil
		}
	}
	return catalogModel{}, errors.New("no matching enabled Agent model, check opengencanvas-agent models")
}

func flagPresent(f *flag.FlagSet, name string) bool {
	found := false
	f.Visit(func(option *flag.Flag) { found = found || option.Name == name })
	return found
}

func newRequestID() string {
	var id [16]byte
	rand.Read(id[:])
	id[6] = id[6]&0x0f | 0x40
	id[8] = id[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", id[:4], id[4:6], id[6:8], id[8:10], id[10:])
}

func readToolInput(in io.Reader) (map[string]any, string, error) {
	const maxInput = 120 * 1024
	data, e := io.ReadAll(io.LimitReader(in, maxInput+1))
	if e != nil {
		return nil, "", e
	}
	if len(data) > maxInput || !json.Valid(data) {
		return nil, "", errors.New("stdin must contain a JSON object of at most 120 KiB")
	}
	var input map[string]any
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.UseNumber()
	if e := decoder.Decode(&input); e != nil {
		return nil, "", fmt.Errorf("decode stdin JSON object: %w", e)
	}
	id, _ := input["requestId"].(string)
	if !uuidPattern.MatchString(id) {
		return nil, "", errors.New("stdin JSON must include a UUID requestId")
	}
	return input, id, nil
}

func (c *client) status(ctx context.Context, f *flag.FlagSet, args []string, out io.Writer) error {
	wait := f.Bool("wait", false, "wait for a final result or a request for input")
	requestID := f.String("request-id", "", "query by the original submission request ID")
	if e := f.Parse(args); e != nil {
		return e
	}
	if *requestID != "" && f.NArg() == 0 {
		return c.readRun(ctx, map[string]string{"requestId": *requestID}, *wait, out)
	}
	if *requestID == "" && f.NArg() == 1 {
		return c.readRun(ctx, map[string]string{"runId": f.Arg(0)}, *wait, out)
	}
	return errors.New("status expects one run ID or --request-id")
}

func (c *client) readRun(ctx context.Context, input map[string]string, wait bool, out io.Writer) error {
	var raw []byte
	var e error
	if wait {
		raw, e = c.awaitRun(ctx, input)
	} else {
		raw, e = c.call(ctx, statusTool, input)
	}
	if raw == nil {
		return e
	}
	return errors.Join(printJSON(out, raw), e)
}

func (c *client) awaitRun(ctx context.Context, input map[string]string) ([]byte, error) {
	for {
		raw, e := c.call(ctx, statusTool, input)
		if e != nil {
			return nil, e
		}
		delay, resultErr := waitDecision(raw)
		if delay == 0 {
			return raw, resultErr
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(delay):
		}
	}
}

func waitDecision(raw []byte) (time.Duration, error) {
	var result struct {
		Run struct {
			Status string `json:"status"`
		} `json:"run"`
		PollAfterSeconds int  `json:"pollAfterSeconds"`
		RequiresOpenPage bool `json:"requiresOpenPage"`
	}
	if e := json.Unmarshal(raw, &result); e != nil {
		return 0, e
	}
	switch result.Run.Status {
	case "queued", "running", "waiting_external":
		if !result.RequiresOpenPage {
			return time.Duration(max(3, min(result.PollAfterSeconds, 30))) * time.Second, nil
		}
	case "succeeded":
		return 0, nil
	}
	return 0, fmt.Errorf("run status: %q", result.Run.Status)
}

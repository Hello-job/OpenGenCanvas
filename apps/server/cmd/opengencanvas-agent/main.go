package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
)

const defaultOrigin = "http://127.0.0.1:3030"

const usage = `Usage: opengencanvas-agent [command] [options]

  chat                                  Open an interactive conversation (default)
  login [--read-only]                   Authorize in a browser
  logout                                Revoke this CLI connection
  models                                List available models and skills
  canvases [--query NAME] [--offset N]   Find authorized canvases
  sessions [--after SESSION_ID]         List sessions for this connection
  run [--wait] [options] PROMPT         Submit a task (use - for stdin)
  run [--wait] --input                  Submit a full JSON request from stdin
  status [--wait] RUN_ID                Read a run
  status [--wait] --request-id ID       Recover a run by its original request ID
  answer                                Answer a pending question with JSON from stdin
  stop RUN_ID                           Request stopping a run
  artifact ARTIFACT_ID                  Read a saved artifact

OPENGENCANVAS_URL accepts a site or MCP URL (default http://127.0.0.1:3030).
Command results are JSON on stdout. Diagnostics and login instructions go to stderr.
Run a command with --help to see its options.
`

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if e := execute(ctx, os.Args[1:]); e != nil && !errors.Is(e, flag.ErrHelp) {
		fmt.Fprintln(os.Stderr, e)
		if ctx.Err() != nil {
			os.Exit(130)
		}
		os.Exit(1)
	}
}

func execute(ctx context.Context, args []string) error {
	if len(args) == 0 {
		args = []string{"chat"}
	}
	if args[0] == "--help" || args[0] == "-h" || args[0] == "help" {
		fmt.Fprint(os.Stdout, usage)
		return nil
	}
	origin, e := parseOrigin(os.Getenv("OPENGENCANVAS_URL"))
	if e != nil {
		return e
	}
	c := newClient(origin)
	defer c.close()
	f := flag.NewFlagSet(args[0], flag.ContinueOnError)
	f.SetOutput(os.Stderr)
	switch args[0] {
	case "chat":
		f.Usage = func() { fmt.Fprintln(os.Stderr, chatHelp) }
		if _, e := parseArgs(f, args[1:], 0); e != nil {
			return e
		}
		return c.chat(ctx, os.Stdin, os.Stdout)
	case "login":
		readOnly := f.Bool("read-only", false, "request read access only")
		if _, e := parseArgs(f, args[1:], 0); e != nil {
			return e
		}
		return c.login(ctx, *readOnly, os.Stderr)
	case "logout":
		if _, e := parseArgs(f, args[1:], 0); e != nil {
			return e
		}
		return c.logout(ctx)
	default:
		return c.runCommand(ctx, f, args[1:], os.Stdin, os.Stdout, os.Stderr)
	}
}

func parseOrigin(raw string) (string, error) {
	if raw == "" {
		return defaultOrigin, nil
	}
	u, e := url.Parse(raw)
	if e != nil || u.Hostname() == "" || u.User != nil || u.ForceQuery || u.RawQuery != "" ||
		strings.Contains(raw, "#") || u.Opaque != "" || u.RawPath != "" ||
		(u.Path != "" && u.Path != "/" && u.Path != mcpPath) {
		return "", errors.New("OPENGENCANVAS_URL must be the OpenGenCanvas site origin or its /api/v1/mcp endpoint")
	}
	host := u.Hostname()
	if u.Scheme != "https" && (u.Scheme != "http" || (host != "localhost" && host != "127.0.0.1" && host != "::1")) {
		return "", errors.New("OPENGENCANVAS_URL requires HTTPS or loopback HTTP")
	}
	return u.Scheme + "://" + u.Host, nil
}

func parseArgs(f *flag.FlagSet, args []string, count int) ([]string, error) {
	if e := f.Parse(args); e != nil {
		return nil, e
	}
	if f.NArg() != count {
		return nil, fmt.Errorf("%s expects %d positional argument(s). See opengencanvas-agent --help", f.Name(), count)
	}
	return f.Args(), nil
}

func printJSON(w io.Writer, raw []byte) error {
	_, e := fmt.Fprintln(w, string(raw))
	return e
}

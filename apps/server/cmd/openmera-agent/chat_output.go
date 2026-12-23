package main

import (
	"fmt"
	"io"
	"strings"
)

type chatOutput struct {
	requestID string
	shown     strings.Builder
	lineOpen  bool
}

func (o *chatOutput) reset(requestID string) {
	if o.requestID != requestID {
		*o = chatOutput{requestID: requestID}
	}
}

func (o *chatOutput) delta(out io.Writer, requestID, text string) error {
	o.reset(requestID)
	if e := o.writeText(out, text); e != nil {
		return e
	}
	o.shown.WriteString(text)
	return nil
}

func (o *chatOutput) reconcile(out io.Writer, requestID string, blocks []string) error {
	o.reset(requestID)
	// The durable assistant message can split the same generated characters
	// across multiple blocks. Compare text independently of those boundaries.
	text := strings.Join(blocks, "")
	if text == "" {
		return nil
	}
	if !strings.HasPrefix(text, o.shown.String()) {
		if e := o.finishLine(out); e != nil {
			return e
		}
		if _, e := fmt.Fprintln(out, "Updated response"); e != nil {
			return e
		}
		o.shown.Reset()
	}

	skip := o.shown.Len()
	for i, block := range blocks {
		if skip >= len(block) {
			skip -= len(block)
			continue
		}
		if i > 0 && skip == 0 {
			if e := o.finishLine(out); e != nil {
				return e
			}
		}
		if e := o.writeText(out, block[skip:]); e != nil {
			return e
		}
		skip = 0
	}
	o.shown.WriteString(text[o.shown.Len():])
	return nil
}

func (o *chatOutput) writeText(out io.Writer, text string) error {
	add := terminalText(text)
	if _, e := io.WriteString(out, add); e != nil {
		return e
	}
	if add != "" {
		o.lineOpen = !strings.HasSuffix(add, "\n")
	}
	return nil
}

func (o *chatOutput) finishLine(out io.Writer) error {
	if !o.lineOpen {
		return nil
	}
	if _, e := fmt.Fprintln(out); e != nil {
		return e
	}
	o.lineOpen = false
	return nil
}

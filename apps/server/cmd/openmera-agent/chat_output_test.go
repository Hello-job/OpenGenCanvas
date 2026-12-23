package main

import (
	"strings"
	"testing"
)

func TestChatOutputReconcilesStreamWithPersistedText(t *testing.T) {
	var output strings.Builder
	var stream chatOutput
	for _, text := range []string{"先显示", "正文"} {
		if e := stream.delta(&output, "request-1", text); e != nil {
			t.Fatal(e)
		}
	}
	if output.String() != "先显示正文" {
		t.Fatalf("unexpected live text %q", output.String())
	}
	for range 2 {
		if e := stream.reconcile(&output, "request-1", []string{"先显示", "正文。"}); e != nil {
			t.Fatal(e)
		}
	}
	if e := stream.finishLine(&output); e != nil {
		t.Fatal(e)
	}
	if e := stream.delta(&output, "request-2", "先显示\x1b正文。"); e != nil {
		t.Fatal(e)
	}
	if output.String() != "先显示正文。\n先显示正文。" {
		t.Fatalf("unexpected final or new run text %q", output.String())
	}
}

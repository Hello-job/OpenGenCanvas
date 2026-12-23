package metering

import (
	"strings"
	"testing"
)

func TestBoundedExpressions(t *testing.T) {
	values := Facts{"duration": "5", "usage_units": "8.5"}
	for src, want := range map[string]string{
		"ceil(duration * 1280 * 720 * 24 / 1024)": "108000",
		"min(3, max(1, usage_units * 0.25))":      "17/8",
		"floor(0 - 1.01) + 3":                     "1",
		"0.1 + 0.2":                               "3/10",
	} {
		v, err := Value(src, values)
		if err != nil || v.RatString() != want {
			t.Fatalf("%s => %v, %v", src, v, err)
		}
	}
	for _, src := range []string{"", "0", "-2", "1-2", "2/0", "foo(2)", "duration.x", "1 << 2",
		"0x04", "2e99", "01", "1_0", "x[1]", "1 /*a*/", "ceil(1,2)", "ceil(1...)", "99 / missing",
		"min(1,missing)", strings.Repeat("(", 30) + "2" + strings.Repeat(")", 30),
		strings.Repeat("1+", 320) + "1"} {
		if v, err := Value(src, values); err == nil {
			t.Errorf("accepted %q: %v", src, v)
		}
	}
}

func TestPluginBoundaries(t *testing.T) {
	s := Schema{Request: Facts{"duration": "5"}, Tokens: true, Fields: []Field{{Key: "usage_credits",
		Path: "data.credits", Unit: "credit"}}}
	for _, p := range []Program{
		{Plugin: "unknown", Formula: "1"}, {Plugin: "tokens", Formula: "duration"},
		{Plugin: "tokens", Formula: "usage_credits"}, {Plugin: "request", Formula: "output_tokens"},
		{Plugin: "receipt", Formula: "usage_new"}, {Plugin: "receipt", Formula: "usage_credits",
			Hold: "usage_credits"},
		{Plugin: "request", Formula: "duration", Estimate: "1"},
	} {
		if p.Validate(s) == nil {
			t.Fatal("unsupported variable", p)
		}
	}
	p := Program{Plugin: "receipt", Formula: "usage_credits * duration", Hold: "duration * 3"}
	if p.Validate(s) != nil {
		t.Fatal(p)
	}
	f := Frozen{Program: p, Request: s.Request}
	if _, err := f.Final(Facts{"duration": "500", "output_tokens": "5"}); err == nil {
		t.Fatal("missing usage accepted")
	}
	v, e := f.Final(Facts{"duration": "500", "usage_credits": "1.25"})
	if e != nil || v.RatString() != "25/4" {
		t.Fatal(v, e)
	}
}

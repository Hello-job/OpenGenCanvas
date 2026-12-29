package credits

import (
	"testing"

	"opengencanvas.local/server/internal/metering"
)

func TestChatCacheWritePricing(t *testing.T) {
	p := metering.Program{
		Plugin:  "tokens",
		Formula: "(input_tokens - cached_tokens)*8 + cached_tokens*0.4 + cache_write_tokens*2 + output_tokens*40",
	}
	if err := p.Validate(metering.Schema{Tokens: true}); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		details string
		want    int64
	}{
		{`{"cached_tokens":10,"cache_write_tokens":20}`, 804},
		{`{"cached_tokens":10}`, 764},
		{`{"cached_tokens":10,"cache_write_tokens":95}`, 0},
	} {
		raw := []byte(`{"prompt_tokens":100,"completion_tokens":1,"prompt_tokens_details":` + tc.details + `}`)
		u := readTokenUsage(SanitizeUsage(SanitizeUsage(raw)))
		v, err := (metering.Frozen{Program: p}).Final(u.facts())
		if tc.want == 0 && err == nil || tc.want != 0 && (err != nil || !v.IsInt() || v.Num().Int64() != tc.want) {
			t.Fatal(tc.details, v, err)
		}
	}
}

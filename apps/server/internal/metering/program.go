package metering

import (
	"encoding/json"
	"math/big"
	"regexp"
	"strings"
)

type Field struct {
	Key  string `json:"key"`
	Path string `json:"path"`
	Unit string `json:"unit"`
}

var usageKey = regexp.MustCompile(`^usage_[a-z][a-z0-9_]{0,31}$`)
var unit = regexp.MustCompile(`^[a-z][a-z0-9_]{0,23}$`)

func ValidFields(fields []Field, validPath func(string) bool) bool {
	if len(fields) > 12 {
		return false
	}
	seen := map[string]bool{}
	for _, f := range fields {
		if !usageKey.MatchString(f.Key) || seen[f.Key] || !unit.MatchString(f.Unit) || !validPath(f.Path) {
			return false
		}
		seen[f.Key] = true
	}
	return true
}

// Only configured numeric fields enter the receipt. Missing fields are never zero-filled.
func Extract(fields []Field, read func(string) string) Facts {
	out := Facts{}
	for _, f := range fields {
		if n := read(f.Path); decimal.MatchString(n) {
			out[f.Key] = n
		}
	}
	return out
}

func ReadMeters(raw json.RawMessage) Facts {
	var out Facts
	if json.Unmarshal(raw, &out) != nil || len(out) > 12 {
		return nil
	}
	for k, v := range out {
		if !usageKey.MatchString(k) || !decimal.MatchString(v) {
			return nil
		}
	}
	return out
}

type Program struct {
	Plugin   string `json:"plugin"`
	Formula  string `json:"formula"`
	Estimate string `json:"estimate,omitempty"`
	Hold     string `json:"hold,omitempty"`
}

type Frozen struct {
	Program Program `json:"program"`
	Request Facts   `json:"request"`
}

type Schema struct {
	Request Facts
	Tokens  bool
	Fields  []Field
}

type plugin struct {
	measured bool
	counters func(Schema) Facts
	accepts  func(string) bool
}

var plugins = map[string]plugin{
	"request": {false, func(Schema) Facts { return nil }, func(string) bool { return false }},
	"tokens": {true, func(s Schema) Facts {
		if !s.Tokens {
			return nil
		}
		return Facts{
			"input_tokens":       "1000",
			"output_tokens":      "200",
			"cached_tokens":      "100",
			"cache_write_tokens": "50",
			"total_tokens":       "1200",
		}
	}, func(key string) bool {
		return key == "input_tokens" || key == "output_tokens" || key == "total_tokens" || key == "cached_tokens" ||
			key == "cache_write_tokens"
	}},
	"receipt": {true, func(s Schema) Facts {
		return Extract(s.Fields, func(string) string { return "1" })
	}, usageKey.MatchString},
}

func (p Program) Metered() bool { return plugins[p.Plugin].measured }

func (p Program) Uses(key string) bool {
	for _, src := range []string{p.Formula, p.Hold, p.Estimate} {
		for _, v := range strings.FieldsFunc(src, func(r rune) bool {
			return !(r == '_' || r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
		}) {
			if v == key {
				return true
			}
		}
	}
	return false
}

func (p Program) Validate(s Schema) error {
	adapter, ok := plugins[p.Plugin]
	if !ok || !adapter.measured && (p.Estimate != "" || p.Hold != "") {
		return ErrExpression
	}
	for _, src := range []string{p.Hold, p.Estimate} {
		if src != "" {
			if _, err := Value(src, s.Request); err != nil {
				return err
			}
		}
	}
	counters := adapter.counters(s)
	all := Facts{}
	for k, v := range s.Request {
		all[k] = v
	}
	for k, v := range counters {
		all[k] = v
	}
	read := map[string]bool{}
	n, err := evaluate(p.Formula, all, read)
	if err != nil || n.Sign() <= 0 {
		return ErrExpression
	}
	if !adapter.measured {
		return nil
	}
	for k := range counters {
		if read[k] {
			return nil
		}
	}
	return ErrExpression
}

func Value(src string, values Facts) (*big.Rat, error) {
	n, err := evaluate(src, values, map[string]bool{})
	if err != nil || n.Sign() <= 0 {
		return nil, ErrExpression
	}
	return n, nil
}

func (f Frozen) Final(usage Facts) (*big.Rat, error) {
	adapter, ok := plugins[f.Program.Plugin]
	if !ok {
		return nil, ErrExpression
	}
	all := Facts{}
	for k, v := range f.Request {
		all[k] = v
	}
	for k, v := range usage {
		if _, exists := all[k]; !exists && adapter.accepts(k) {
			all[k] = v
		}
	}
	return Value(f.Program.Formula, all)
}

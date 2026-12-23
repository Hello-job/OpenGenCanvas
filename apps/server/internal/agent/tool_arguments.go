package agent

import (
	"bytes"
	"encoding/json"
	"io"
)

// PostgreSQL JSONB reorders object keys. Compare decoded values when checking a
// durable call against Pi's arguments; keep the existing request/receipt hashes
// unchanged so old accepted runs can still recover by their original request ID.
func canonicalToolArguments(input json.RawMessage) (json.RawMessage, error) {
	decoder := json.NewDecoder(bytes.NewReader(input))
	decoder.UseNumber() // Do not round numeric parameters through float64.
	var value any
	if e := decoder.Decode(&value); e != nil {
		return nil, e
	}
	var trailing any
	if e := decoder.Decode(&trailing); e != io.EOF {
		return nil, ErrInvalid
	}
	return json.Marshal(value)
}

func sameToolArguments(a, b json.RawMessage) bool {
	left, e := canonicalToolArguments(a)
	if e != nil {
		return false
	}
	right, e := canonicalToolArguments(b)
	return e == nil && bytes.Equal(left, right)
}

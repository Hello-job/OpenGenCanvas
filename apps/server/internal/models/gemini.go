package models

import (
	"regexp"
	"strings"
)

// Gemini model aliases are a single URL path component, including on a relay.
var geminiModelID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$`)

func ValidGeminiModelID(id string) bool { return geminiModelID.MatchString(id) }

// Derive discovery and invocation endpoints from the same validated channel.
func GeminiBase(base string) string {
	base = strings.TrimSuffix(strings.TrimRight(base, "/"), "/openai")
	if strings.HasSuffix(base, "/v1beta") {
		return base
	}
	return strings.TrimSuffix(base, "/v1") + "/v1beta"
}

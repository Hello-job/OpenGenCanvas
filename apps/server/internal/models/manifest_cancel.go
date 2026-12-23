package models

import (
	"strings"
)

// ManifestCancel declares an upstream cancellation request. Only the frozen
// poll operation can subsequently confirm the cancellation.
type ManifestCancel struct {
	Method string `json:"method"`
	Path   string `json:"path"`
}

func (c ManifestCancel) valid(p ManifestPoll) bool {
	if c.Method != "POST" && c.Method != "DELETE" {
		return false
	}
	if strings.Count(c.Path, "{id}") != 1 ||
		!manifestPath.MatchString(strings.Replace(c.Path, "{id}", "id", 1)) {
		return false
	}
	if c.Method == "POST" && (c.Path == p.Path || !strings.HasSuffix(c.Path, "/cancel")) {
		return false
	}
	for _, state := range p.States {
		if state == "cancelled" {
			return true
		}
	}
	return false
}

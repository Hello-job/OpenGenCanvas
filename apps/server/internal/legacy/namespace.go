// Package legacy reads identifiers already persisted before the project was renamed.
// Do not use these identifiers for new tasks, messages or public metadata.
package legacy

import "strings"

const ProductName = "OpenMera"

// JobKinds allows River to drain queued and retryable jobs without rewriting
// their payloads, unique keys or attempt history.
func JobKinds(kind string) []string {
	suffix, ok := strings.CutPrefix(kind, "opengencanvas.")
	if !ok {
		return nil
	}
	return []string{strings.ToLower(ProductName) + "." + suffix}
}

// VisionMarker normalizes only the namespace. The usual asset and scope
// checks still apply to every marker from a saved conversation.
func VisionMarker(marker string) string {
	if suffix, ok := strings.CutPrefix(marker, strings.ToLower(ProductName)+"-"); ok {
		return "opengencanvas-" + suffix
	}
	return marker
}

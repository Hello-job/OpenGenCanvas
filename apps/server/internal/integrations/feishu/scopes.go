package feishu

import (
	"encoding/json"
	"strings"
)

// Scopes is the legacy document profile; RequestedScopes orders all implemented scopes.
const Scopes = "docx:document:readonly wiki:wiki:readonly offline_access"
const SearchScope = "search:docs:read"
const BrowseScope = "space:document:retrieve"
const MetadataScope = "drive:drive.metadata:readonly"
const RequestedScopes = Scopes + " " + SearchScope + " " + BrowseScope + " " + MetadataScope

func allCapabilities() []string {
	return []string{"read_docx_link", "read_wiki_docx_link", "search_documents", "browse_files"}
}

func normalizeCapabilities(selected []string) ([]string, error) {
	if selected == nil || len(selected) > len(allCapabilities()) {
		return nil, ErrInvalid
	}
	seen := map[string]bool{}
	for _, capability := range selected {
		if seen[capability] {
			return nil, ErrInvalid
		}
		seen[capability] = true
	}
	result := []string{}
	for _, capability := range allCapabilities() {
		if seen[capability] {
			result = append(result, capability)
			delete(seen, capability)
		}
	}
	if len(seen) != 0 {
		return nil, ErrInvalid
	}
	return result, nil
}

func selectionScopes(selected []string) string {
	if len(selected) == 0 {
		return ""
	}
	required := map[string][]string{
		"read_docx_link":      {"docx:document:readonly"},
		"read_wiki_docx_link": {"docx:document:readonly", "wiki:wiki:readonly"},
		"search_documents":    {SearchScope, MetadataScope},
		"browse_files":        {BrowseScope},
	}
	seen := map[string]bool{"offline_access": true}
	for _, capability := range selected {
		for _, scope := range required[capability] {
			seen[scope] = true
		}
	}
	result := []string{}
	for _, scope := range strings.Fields(RequestedScopes) {
		if seen[scope] {
			result = append(result, scope)
		}
	}
	return strings.Join(result, " ")
}

func capabilitiesJSON(selected []string) string {
	encoded, _ := json.Marshal(selected) // A validated string slice has no unsupported JSON values.
	return string(encoded)
}

func containsScopes(granted string, required ...string) bool {
	values := " " + strings.Join(strings.Fields(granted), " ") + " "
	for _, scope := range required {
		if !strings.Contains(values, " "+scope+" ") {
			return false
		}
	}
	return true
}

func grantCapabilities(scopes string) []string {
	capabilities := []string{}
	if containsScopes(scopes, "docx:document:readonly") {
		capabilities = append(capabilities, "read_docx_link")
	}
	if containsScopes(scopes, "docx:document:readonly", "wiki:wiki:readonly") {
		capabilities = append(capabilities, "read_wiki_docx_link")
	}
	if containsScopes(scopes, SearchScope, MetadataScope) {
		capabilities = append(capabilities, "search_documents")
	}
	if containsScopes(scopes, BrowseScope) {
		capabilities = append(capabilities, "browse_files")
	}
	return capabilities
}

func missingScopes(scopes string, selected []string) []string {
	return missingUserScopes(scopes, strings.Fields(selectionScopes(selected)))
}

func missingUserScopes(granted string, selected []string) []string {
	missing := []string{}
	for _, scope := range selected {
		if !containsScopes(granted, scope) {
			missing = append(missing, scope)
		}
	}
	return missing
}

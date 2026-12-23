package feishu

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
	"sort"
)

//go:embed catalog/permissions.json
var permissionCatalogJSON []byte

type PermissionEntry struct {
	Scope        string   `json:"scope"`
	Label        string   `json:"label"`
	Business     string   `json:"business"`
	BusinessName string   `json:"businessName"`
	Identities   []string `json:"identities"`
	Offline      bool     `json:"offline"`
	Historical   bool     `json:"historical"`
}

type PermissionCatalog struct {
	Version   string            `json:"version"`
	SourceURL string            `json:"sourceUrl"`
	FetchedAt string            `json:"fetchedAt"`
	Entries   []PermissionEntry `json:"entries"`
}

var fullCatalog, permissionIndex, permissionCatalogErr = loadPermissionCatalog()

func loadPermissionCatalog() (PermissionCatalog, map[string]PermissionEntry, error) {
	var catalog PermissionCatalog
	if err := json.Unmarshal(permissionCatalogJSON, &catalog); err != nil {
		return catalog, nil, err
	}
	index := map[string]PermissionEntry{}
	for _, entry := range catalog.Entries {
		if entry.Scope == "" || entry.Label == "" || len(entry.Identities) == 0 || index[entry.Scope].Scope != "" {
			return catalog, nil, fmt.Errorf("invalid Feishu permission catalog")
		}
		for _, identity := range entry.Identities {
			if identity != "user" && identity != "tenant" {
				return catalog, nil, fmt.Errorf("invalid Feishu permission identity")
			}
		}
		index[entry.Scope] = entry
	}
	if catalog.Version == "" || len(index) == 0 {
		return catalog, nil, fmt.Errorf("empty Feishu permission catalog")
	}
	return catalog, index, nil
}

func Catalog() PermissionCatalog { return fullCatalog }

func normalizePermissionScopes(scopes []string, identity string) ([]string, error) {
	if scopes == nil || len(scopes) > len(permissionIndex) {
		return nil, ErrInvalid
	}
	seen := map[string]bool{}
	for _, scope := range scopes {
		entry, ok := permissionIndex[scope]
		if !ok || entry.Offline || seen[scope] || !slices.Contains(entry.Identities, identity) {
			return nil, ErrInvalid
		}
		seen[scope] = true
	}
	if identity == "user" && len(seen) > 0 {
		seen["offline_access"] = true
	}
	result := make([]string, 0, len(seen))
	for scope := range seen {
		result = append(result, scope)
	}
	sort.Strings(result)
	return result, nil
}

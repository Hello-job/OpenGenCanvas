package generation

// Internal references come only from the Agent service's frozen style snapshot.
// Public JSON cannot populate them. Visible canvas references still match exactly,
// and the ordinary asset ownership and model capacity checks validate the full list.
func mergeAgentReferences(visible, internal []string) []string {
	result := append([]string{}, visible...)
	seen := map[string]bool{}
	for _, id := range result {
		seen[id] = true
	}
	for _, id := range internal {
		if !seen[id] {
			result = append(result, id)
			seen[id] = true
		}
	}
	return result
}

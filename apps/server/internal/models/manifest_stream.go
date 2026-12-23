package models

type ManifestStream struct {
	DataPath  string   `json:"dataPath"`
	Framing   string   `json:"framing,omitempty"`
	EndPath   string   `json:"endPath,omitempty"`
	EndValues []string `json:"endValues,omitempty"`
}

func (s ManifestStream) valid() bool {
	if !selector.MatchString(s.DataPath) || s.Framing != "" && s.Framing != "json" && s.Framing != "sse" ||
		(s.EndPath == "") != (len(s.EndValues) == 0) || len(s.EndValues) > 8 ||
		s.EndPath != "" && !selector.MatchString(s.EndPath) {
		return false
	}
	for _, value := range s.EndValues {
		if !selector.MatchString(value) {
			return false
		}
	}
	return true
}

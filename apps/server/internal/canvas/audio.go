package canvas

func AudioModeOK(mode string) bool { return mode == "tts" || mode == "music" || mode == "soundEffect" }
func audioDataOK(n Node) bool {
	a := n.Data.Audio
	if n.Type != "audio" {
		return a == nil
	}
	if a == nil {
		return n.Data.Generation == nil && n.Data.Prompt == "" && n.TaskID == ""
	}
	if a.VoiceID != "" && (a.Mode != "tts" || !validID(a.VoiceID)) {
		return false
	}
	if !AudioModeOK(a.Mode) || a.Drafts == nil || len(a.Drafts) > 2 {
		return false
	}
	for mode, draft := range a.Drafts {
		if draft.VoiceID != "" && (mode != "tts" || !validID(draft.VoiceID)) {
			return false
		}
		if !AudioModeOK(mode) || mode == a.Mode || len([]rune(draft.Prompt)) > 100000 || len(draft.PromptParts) > 10000 || !generationOK(draft.Generation) {
			return false
		}
	}
	return true
}

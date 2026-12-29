package agent

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"golang.org/x/text/unicode/norm"
	"opengencanvas.local/server/internal/canvas"
	"strings"
)

type scriptAssetResponse struct {
	Key         *string `json:"key"`
	Kind        *string `json:"kind"`
	Name        *string `json:"name"`
	Description *string `json:"description"`
}
type scriptDialogueResponse struct {
	Kind         string `json:"kind"`
	Text         string `json:"text"`
	CharacterKey string `json:"characterKey,omitempty"`
}
type scriptShotResponse struct {
	SourceVideoIndex *int                     `json:"sourceVideoIndex"`
	SourceStart      *float64                 `json:"sourceStart"`
	SourceEnd        *float64                 `json:"sourceEnd"`
	Emotion          string                   `json:"emotion"`
	BGM              string                   `json:"bgm"`
	SFX              string                   `json:"sfx"`
	DialogueLines    []scriptDialogueResponse `json:"dialogueLines"`
	ID               string                   `json:"id"`
	Duration         *float64                 `json:"duration"`
	Description      *string                  `json:"description"`
	ShotSize         *string                  `json:"shotSize"`
	Lighting         *string                  `json:"lighting"`
	Dialogue         *string                  `json:"dialogue"`
	Sound            *string                  `json:"sound"`
	Camera           *string                  `json:"camera"`
	AssetKeys        *[]string                `json:"assetKeys"`
	ImagePrompt      *string                  `json:"imagePrompt"`
	VideoPrompt      *string                  `json:"videoPrompt"`
}

func scriptIdentity(seed, kind, key string) string {
	b := sha256.Sum256([]byte(seed + "\x00" + kind + "\x00" + key))
	b[6], b[8] = b[6]&15|64, b[8]&63|128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:16])
}
func scriptName(kind, name string) string {
	return kind + ":" + strings.ToLower(norm.NFKC.String(strings.TrimSpace(name)))
}
func parseScriptResult(content string, snap *scriptSnapshot, seed string) (*canvas.ScriptDocument, error) {
	if len(content) > 120*1024 {
		return nil, ErrInvalid
	}
	first, last := strings.IndexByte(content, '{'), strings.LastIndexByte(content, '}')
	if first < 0 || last < first {
		return nil, ErrInvalid
	}
	var response struct {
		Style  *string                `json:"style"`
		Assets *[]scriptAssetResponse `json:"assets"`
		Shots  *[]scriptShotResponse  `json:"shots"`
	}
	if err := json.Unmarshal([]byte(content[first:last+1]), &response); err != nil {
		return nil, ErrInvalid
	}
	if response.Shots == nil || len(*response.Shots) > 100 {
		return nil, ErrInvalid
	}
	var doc canvas.ScriptDocument
	if err := json.Unmarshal(raw(snap.Document), &doc); err != nil {
		return nil, err
	}
	keys := map[string]string{}
	if snap.Mode == "full" || snap.Mode == "assets" {
		if response.Assets == nil || len(*response.Assets) > 100 {
			return nil, ErrInvalid
		}
		if snap.Mode == "full" {
			if len(*response.Shots) == 0 {
				return nil, ErrInvalid
			}
			doc.Assets = []canvas.ScriptAsset{}
			if response.Style != nil {
				doc.Style = *response.Style
			}
		}
		names := map[string]bool{}
		for _, a := range *response.Assets {
			if a.Key == nil || *a.Key == "" || keys[*a.Key] != "" || a.Kind == nil || a.Name == nil || a.Description == nil || strings.TrimSpace(*a.Name) == "" || (*a.Kind != "character" && *a.Kind != "scene" && *a.Kind != "prop") {
				return nil, ErrInvalid
			}
			identity := scriptName(*a.Kind, *a.Name)
			if names[identity] {
				return nil, ErrInvalid
			}
			names[identity] = true
			var match *canvas.ScriptAsset
			if snap.Mode == "assets" {
				for i := range doc.Assets {
					if scriptName(doc.Assets[i].Kind, doc.Assets[i].Name) == identity {
						match = &doc.Assets[i]
						break
					}
				}
			}
			if match != nil {
				keys[*a.Key] = match.ID
				if strings.TrimSpace(match.Description) == "" {
					match.Description = *a.Description
				}
			} else {
				aid := scriptIdentity(seed, "asset", *a.Key)
				keys[*a.Key] = aid
				doc.Assets = append(doc.Assets, canvas.ScriptAsset{ID: aid, Kind: *a.Kind, Name: *a.Name, Description: *a.Description})
			}
		}
	}
	switch snap.Mode {
	case "full":
		doc.Shots = []canvas.ScriptShot{}
		for i, s := range *response.Shots {
			if s.Duration == nil || s.Description == nil || s.ShotSize == nil || s.Lighting == nil || s.Dialogue == nil || s.Sound == nil || s.Camera == nil || s.AssetKeys == nil {
				return nil, ErrInvalid
			}
			shot := canvas.ScriptShot{ID: scriptIdentity(seed, "shot", fmt.Sprint(i)), Duration: *s.Duration, Description: *s.Description, ShotSize: *s.ShotSize, Lighting: *s.Lighting, Dialogue: *s.Dialogue, Sound: *s.Sound, Camera: *s.Camera, AssetIDs: []string{}}
			if s.SourceVideoIndex != nil || s.SourceStart != nil || s.SourceEnd != nil {
				videos := []canvas.ScriptMediaReference{}
				for _, ref := range snap.Media {
					if ref.Kind == "video" {
						videos = append(videos, ref)
					}
				}
				if s.SourceVideoIndex == nil || s.SourceStart == nil || s.SourceEnd == nil || *s.SourceVideoIndex < 1 || *s.SourceVideoIndex > len(videos) {
					return nil, ErrInvalid
				}
				shot.SourceVideoNodeID = videos[*s.SourceVideoIndex-1].NodeID
				shot.SourceStart, shot.SourceEnd = s.SourceStart, s.SourceEnd
			}
			seen := map[string]bool{}
			for _, key := range *s.AssetKeys {
				aid := keys[key]
				if aid == "" {
					return nil, ErrInvalid
				}
				if !seen[aid] {
					shot.AssetIDs = append(shot.AssetIDs, aid)
					seen[aid] = true
				}
			}
			shot.Emotion, shot.BGM, shot.SFX = s.Emotion, s.BGM, s.SFX
			if len(s.DialogueLines) > 50 {
				return nil, ErrInvalid
			}
			for lineIndex, line := range s.DialogueLines {
				characterID := ""
				if line.CharacterKey != "" {
					characterID = keys[line.CharacterKey]
					if characterID == "" {
						return nil, ErrInvalid
					}
				}
				shot.DialogueLines = append(shot.DialogueLines, canvas.ScriptDialogueLine{ID: scriptIdentity(seed, "dialogue", fmt.Sprintf("%d:%d", i, lineIndex)), Kind: line.Kind, Text: line.Text, CharacterRef: characterID})
				if characterID != "" && !seen[characterID] {
					shot.AssetIDs = append(shot.AssetIDs, characterID)
					seen[characterID] = true
				}
			}

			doc.Shots = append(doc.Shots, shot)
		}
	case "assets":
		seen := map[string]bool{}
		for _, s := range *response.Shots {
			var shot *canvas.ScriptShot
			for i := range doc.Shots {
				if doc.Shots[i].ID == s.ID {
					shot = &doc.Shots[i]
					break
				}
			}
			if shot == nil || seen[s.ID] || s.AssetKeys == nil {
				return nil, ErrInvalid
			}
			seen[s.ID] = true
			refs := map[string]bool{}
			for _, aid := range shot.AssetIDs {
				refs[aid] = true
			}
			for _, key := range *s.AssetKeys {
				aid := keys[key]
				if aid == "" {
					return nil, ErrInvalid
				}
				if !refs[aid] {
					shot.AssetIDs = append(shot.AssetIDs, aid)
					refs[aid] = true
				}
			}
		}
		for i := range doc.Shots {
			doc.Shots[i].Composed = false
			doc.Shots[i].ImagePromptState = "stale"
			doc.Shots[i].VideoPromptState = "stale"
		}
	case "prompts":
		targets, seen := map[string]bool{}, map[string]bool{}
		for _, id := range snap.ShotIDs {
			targets[id] = true
		}
		if len(targets) < 1 || len(targets) > 20 {
			return nil, ErrInvalid
		}
		updates := map[string]scriptShotResponse{}
		for _, s := range *response.Shots {
			if !targets[s.ID] || seen[s.ID] {
				return nil, ErrInvalid
			}
			seen[s.ID] = true
			if s.ImagePrompt == nil || s.VideoPrompt == nil || strings.TrimSpace(*s.ImagePrompt) == "" || strings.TrimSpace(*s.VideoPrompt) == "" || len([]rune(*s.ImagePrompt)) > 8000 || len([]rune(*s.VideoPrompt)) > 8000 {
				continue
			}
			updates[s.ID] = s
		}
		if len(updates) == 0 {
			return nil, ErrInvalid
		}
		for i, s := range doc.Shots {
			if targets[s.ID] {
				v, ok := updates[s.ID]
				doc.Shots[i].Composed = ok
				if ok {
					doc.Shots[i].ImagePromptState = "synced"
					doc.Shots[i].VideoPromptState = "synced"
				} else {
					doc.Shots[i].ImagePromptState = "stale"
					doc.Shots[i].VideoPromptState = "stale"
				}
				if ok {
					doc.Shots[i].ImagePrompt = *v.ImagePrompt
					doc.Shots[i].VideoPrompt = *v.VideoPrompt
				}
			}
		}
	default:
		return nil, ErrInvalid
	}
	doc.Draft = nil
	if !canvas.ScriptDocumentOK(&doc) {
		return nil, ErrInvalid
	}
	return &doc, nil
}

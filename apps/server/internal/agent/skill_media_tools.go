package agent

import (
	"context"
	"embed"
	"encoding/json"
	"math"
	"strings"

	"opengencanvas.local/server/internal/skillruntime"
)

//go:embed skill_scripts/*.py
var skillMediaScripts embed.FS

type skillMediaInput struct {
	AssetID         string  `json:"assetId"`
	OutputID        string  `json:"outputId"`
	ResourcePath    string  `json:"resourcePath"`
	Kind            string  `json:"kind"`
	StartSeconds    float64 `json:"startSeconds"`
	DurationSeconds float64 `json:"durationSeconds"`
	Frames          int     `json:"frames"`
	Language        string  `json:"language"`
}

func skillMediaDefinitions() []toolDefinition {
	fields := map[string]any{
		"assetId":         map[string]any{"type": "string", "maxLength": 36},
		"outputId":        map[string]any{"type": "string", "maxLength": 36},
		"resourcePath":    map[string]any{"type": "string", "maxLength": 1024},
		"kind":            map[string]any{"type": "string", "enum": []string{"image", "video", "audio"}},
		"startSeconds":    map[string]any{"type": "number", "minimum": 0, "maximum": 86400},
		"durationSeconds": map[string]any{"type": "number", "minimum": 0.1, "maximum": 60},
		"frames":          map[string]any{"type": "integer", "minimum": 1, "maximum": 8},
		"language":        map[string]any{"type": "string", "maxLength": 5},
	}
	return []toolDefinition{
		{"inspect_skill_media", "检查技能媒体",
			"Probe owned media or a file in the active frozen skill. Supply exactly one " +
				"assetId, session outputId, or resourcePath, plus kind. Video returns a timestamped " +
				"contact sheet for a " +
				"bounded window (default 30 seconds, 4 frames). Image returns a raster preview. " +
				"Call read_skill_output " +
				"with viewImage=true on the preview to actually see it. Metadata/frames do not transcribe audio. " +
				"Follow nextStartSeconds for later windows; sampled frames cannot prove every frame is correct.",
			object(fields, "kind")},
		{"transcribe_skill_media", "转写技能媒体", "Transcribe owned audio/video offline using bundled Whisper base. " +
			"Supply exactly one assetId, session outputId or resourcePath. A window is at most " +
			"60 seconds (default 30). " +
			"Returns persisted SRT/JSON with absolute timestamps; read them with read_skill_output. Follow " +
			"nextStartSeconds until complete. Automatic transcription needs review; no speaker identification, " +
			"source separation or guaranteed lyric accuracy. language is an optional ISO language code.",
			object(fields, "kind")},
	}
}

func (in skillMediaInput) valid(transcribe bool) bool {
	n := 0
	for _, value := range []string{in.AssetID, in.OutputID, in.ResourcePath} {
		if value != "" {
			n++
		}
	}
	if n != 1 || (in.Kind != "image" && in.Kind != "video" && in.Kind != "audio") ||
		math.IsNaN(in.StartSeconds) || in.StartSeconds < 0 || in.StartSeconds > 86400 ||
		math.IsNaN(in.DurationSeconds) || in.DurationSeconds < 0 || in.DurationSeconds > 60 ||
		in.Frames < 0 || in.Frames > 8 || len(in.Language) > 5 {
		return false
	}
	if in.Language != "" && strings.Trim(in.Language, "abcdefghijklmnopqrstuvwxyz-") != "" {
		return false
	}
	return !transcribe || in.Kind != "image"
}

func (s *Service) inspectSkillMedia(ctx context.Context, r Run, name string,
	args json.RawMessage) (map[string]any, []skillruntime.File, string) {
	var in skillMediaInput
	transcribe := name == "transcribe_skill_media"
	if decodeArgs(args, &in) != nil || !in.valid(transcribe) {
		return nil, nil, "invalid_tool_arguments"
	}
	var body []byte
	var err error
	if in.ResourcePath != "" {
		body, err = s.SkillResource(ctx, r.UserID, r.ID, in.ResourcePath)
	} else {
		body, err = s.skillRuntimeInput(ctx, r,
			skillInputRef{AssetID: in.AssetID, OutputID: in.OutputID, Kind: in.Kind})
	}
	if err != nil {
		return nil, nil, "skill_input_unavailable"
	}
	if len(body) > 64<<20 {
		return nil, nil, "skill_input_too_large"
	}
	script := "inspect.py"
	if transcribe {
		script = "transcribe.py"
	}
	source, err := skillMediaScripts.ReadFile("skill_scripts/" + script)
	if err != nil {
		return nil, nil, "skill_runtime_unavailable"
	}
	result, err := s.SkillSandbox.Run(ctx, skillruntime.Input{Language: "python", Source: string(source),
		Args: []string{string(raw(in))}, Inputs: []skillruntime.File{{Path: "media", Data: body}}})
	if err != nil {
		return nil, nil, "skill_runtime_unavailable"
	}
	value := map[string]any{"exitCode": result.ExitCode, "diagnostic": result.Error, "stdout": result.Stdout,
		"runtimeImage": result.Image}
	if result.Error != "" || result.ExitCode != 0 {
		return value, nil, "skill_script_failed"
	}
	var report map[string]any
	if json.Unmarshal([]byte(result.Stdout), &report) != nil {
		return value, nil, "skill_script_failed"
	}
	value["report"] = report
	delete(value, "stdout")
	return value, result.Files, ""
}

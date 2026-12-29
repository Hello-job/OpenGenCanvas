package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"unicode/utf8"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/agent/skills"
	"opengencanvas.local/server/internal/assets"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/skillruntime"
)

type skillOutput struct {
	ID        string `gorm:"primaryKey"`
	RunID     string
	SessionID string
	UserID    string
	StepID    int64
	Path      string
	ByteSize  int64
	Data      []byte
}

func (skillOutput) TableName() string { return "agent_skill_outputs" }

type skillInputRef struct {
	Path     string `json:"path"`
	AssetID  string `json:"assetId"`
	Kind     string `json:"kind"`
	OutputID string `json:"outputId"`
}
type skillExecutionInput struct {
	Language string            `json:"language"`
	Entry    string            `json:"entry"`
	Source   string            `json:"source"`
	Args     []string          `json:"args"`
	Files    map[string]string `json:"files"`
	Inputs   []skillInputRef   `json:"inputs"`
}

func skillRuntimeDefinitions() []toolDefinition {
	stringField := func(limit int) map[string]any { return map[string]any{"type": "string", "maxLength": limit} }
	definitions := []toolDefinition{
		{"skill_capabilities",
			"查询技能执行能力",
			"Check the actual offline runtime and selected media capabilities. Desktop apps " +
				"and vendor tools are not granted by skill text.", object(nil)},
		{"execute_skill_script", "执行技能脚本",
			"Run Python or JavaScript offline in an isolated container. Supply source OR an " +
				"exact frozen package entry. " +
				"Working directory /workspace; package /workspace/skill; text files " +
				"/workspace/files; owned media /workspace/inputs. " +
				"Write deliverables under /workspace/out; returned download URLs are persisted. " +
				"Python can invoke ffmpeg, ffprobe, chromium or blender. No host paths, network, " +
				"pip/npm installs or credentials. " +
				"150 seconds, 1 GiB RAM, 32 MiB output. Nonzero exit is failure; inspect " +
				"diagnostics before changing code. " +
				"Use only inputs needed for the user request, by returned owned asset/output " +
				"IDs. Never fabricate results.",
			object(map[string]any{
				"language": map[string]any{"type": "string", "enum": []string{"python", "javascript"}},
				"entry":    stringField(1024), "source": stringField(64000),
				"args": map[string]any{"type": "array", "maxItems": 64, "items": stringField(4096)},
				"files": map[string]any{"type": "object",
					"maxProperties":        64,
					"additionalProperties": stringField(64000)},

				"inputs": map[string]any{"type": "array", "maxItems": 16, "items": object(map[string]any{
					"path": stringField(256), "assetId": stringField(36), "outputId": stringField(36),
					"kind": map[string]any{"type": "string", "enum": []string{"image", "video", "audio"}},
				}, "path")},
			}, "language")},
		{"save_session_file",
			"保存会话文件",
			"Save a UTF-8 script, HTML template, SVG, subtitle or document as a downloadable " +
				"file. Does not execute it.",
			object(map[string]any{"path": stringField(256), "content": stringField(64000)}, "path", "content")},
		{"list_audio_voices",
			"查询可用音色",
			"List the current user's available voices for a selected audio model. Does not " +
				"clone voices or generate audio.",
			object(map[string]any{"modelId": stringField(36)}, "modelId")},
	}
	definitions = append(definitions, skillOutputReadDefinition())
	return append(definitions, skillMediaDefinitions()...)
}
func skillRuntimeTool(name string) bool {
	return name == "read_skill_output" || name == "inspect_skill_media" || name == "transcribe_skill_media" ||
		name == "skill_capabilities" ||
		name == "execute_skill_script" ||
		name == "save_session_file" ||
		name == "list_audio_voices"
}
func (s *Service) runSkillRuntimeTool(ctx context.Context, rid string, request rpc) (json.RawMessage, error) {
	var r Run
	var step Step
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var err error
		r, step, err = s.prepareTool(tx, rid, request.CallID, request.Name, request.Arguments)
		return err
	})
	if err != nil || step.Status == "completed" {
		return step.Result, err
	}
	if step.Outcome != "pending" {
		return nil, ErrConflict
	}
	value, outputs, code := s.skillRuntimeValue(ctx, r, request.Name, request.Arguments)
	var result json.RawMessage
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := platform.LockUser(tx, r.UserID); err != nil {
			return err
		}
		current, receipt, err := s.prepareTool(tx, rid, request.CallID, request.Name, request.Arguments)
		if err != nil {
			return err
		}
		if receipt.Status == "completed" {
			result = receipt.Result
			return nil
		}
		if receipt.Outcome != "pending" {
			return ErrConflict
		}
		links, err := saveSkillOutputs(tx, current, receipt, outputs)
		if err != nil {
			return err
		}
		if value == nil {
			value = map[string]any{}
		}
		if code != "" {
			value["error"] = code
		}
		if len(links) > 0 {
			value["files"] = links
		}
		result = raw(map[string]any{"content": skillRuntimeContent(request.Name, value),
			"details": value, "isError": code != ""})
		result, err = s.completeTool(tx, &current, &receipt, request.Name, code, result)
		return err
	})
	return result, err
}
func (s *Service) skillRuntimeValue(ctx context.Context, r Run, name string,
	args json.RawMessage) (map[string]any, []skillruntime.File, string) {
	switch name {
	case "read_skill_output":
		value, code := s.readSkillOutput(ctx, r, args)
		return value, nil, code
	case "inspect_skill_media", "transcribe_skill_media":
		return s.inspectSkillMedia(ctx, r, name, args)
	case "skill_capabilities":
		if decodeArgs(args, &struct{}{}) != nil {
			return nil, nil, "invalid_tool_arguments"
		}
		capabilities, err := s.SkillSandbox.Capabilities(ctx)
		if capabilities == nil {
			capabilities = map[string]any{}
		}
		capabilities["offlineRuntime"] = err == nil
		capabilities["desktopControl"], capabilities["network"] = false, false
		capabilities["voiceDesign"], capabilities["speakerDiarization"] = false, false
		capabilities["audio"] = len(r.MediaOptions.selections("audio")) > 0
		capabilities["modelDiscovery"], capabilities["resourceReader"] = "list_available_models", "read_skill_file"
		capabilities["outputReader"], capabilities["mediaInspection"] = "read_skill_output", "inspect_skill_media"
		capabilities["limits"] = map[string]any{"scriptSeconds": 150, "memoryMiB": 1024, "outputMiB": 32,
			"transcriptionWindowSeconds": 60}
		var snap snapshot
		if s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap) != nil {
			return nil, nil, "skill_package_unavailable"
		}
		capabilities["imageUnderstanding"] = snap.Config.SupportsImages
		capabilities["directorSceneBound"] = snap.Director != nil
		return capabilities, nil, ""
	case "save_session_file":
		var in struct {
			Path    string `json:"path"`
			Content string `json:"content"`
		}
		if decodeArgs(args, &in) != nil || !skills.ValidResourcePath(in.Path) || len(in.Path) > 256 ||
			len(in.Content) > 256000 || !utf8.ValidString(in.Content) {
			return nil, nil, "invalid_tool_arguments"
		}
		return map[string]any{"saved": true}, []skillruntime.File{{Path: in.Path, Data: []byte(in.Content)}}, ""
	case "list_audio_voices":
		return s.skillAudioVoices(ctx, r, args)
	case "execute_skill_script":
		return s.executeSkill(ctx, r, args)
	}
	return nil, nil, "unknown_tool"
}
func (s *Service) skillAudioVoices(ctx context.Context, r Run,
	args json.RawMessage) (map[string]any, []skillruntime.File, string) {
	var in struct {
		ModelID string `json:"modelId"`
	}
	if decodeArgs(args, &in) != nil || !validID(in.ModelID) {
		return nil, nil, "invalid_tool_arguments"
	}
	selected := false
	for _, model := range r.MediaOptions.selections("audio") {
		if model.ID == in.ModelID {
			selected = true
		}
	}
	if !selected || s.Media == nil {
		return nil, nil, "media_model_not_selected"
	}
	voices, err := s.Media.ListVoices(ctx, r.UserID, in.ModelID)
	if err != nil {
		return nil, nil, "audio_voices_unavailable"
	}
	return map[string]any{"voices": voices}, nil, ""
}
func (s *Service) executeSkill(ctx context.Context, r Run, args json.RawMessage) (map[string]any,
	[]skillruntime.File, string) {
	var in skillExecutionInput
	if decodeArgs(args, &in) != nil || len(in.Inputs) > 16 || r.SkillID == "" {
		return nil, nil, "invalid_tool_arguments"
	}
	runtimeInput := skillruntime.Input{Language: in.Language,
		Entry:  in.Entry,
		Source: in.Source,
		Args:   in.Args,
		Files:  in.Files}
	if runtimeInput.Validate() != nil {
		return nil, nil, "invalid_tool_arguments"
	}
	var snap snapshot
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
		return nil, nil, "skill_package_unavailable"
	}
	if snap.OrchestrationVersion > 0 && in.Source != "" {
		return nil, nil, "code_delegation_required"
	}
	if err := hydrateSkillPackage(s.DB.ORM.WithContext(ctx), &snap); err != nil {
		return nil, nil, "skill_package_unavailable"
	}
	runtimeInput.Archive = snap.SkillArchive
	if _, err := skills.OpenPackage(runtimeInput.Archive); err != nil {
		return nil, nil, "skill_package_unavailable"
	}
	total := len(runtimeInput.Archive)
	seen := map[string]bool{}
	for _, ref := range in.Inputs {
		if !skills.ValidResourcePath(ref.Path) || seen[ref.Path] {
			return nil, nil, "invalid_tool_arguments"
		}
		seen[ref.Path] = true
		body, err := s.skillRuntimeInput(ctx, r, ref)
		if err != nil {
			return nil, nil, "skill_input_unavailable"
		}
		total += len(body)
		if total > 96<<20 {
			return nil, nil, "skill_input_too_large"
		}
		runtimeInput.Inputs = append(runtimeInput.Inputs, skillruntime.File{Path: ref.Path, Data: body})
	}
	result, err := s.SkillSandbox.Run(ctx, runtimeInput)
	if errors.Is(err, skillruntime.ErrUnavailable) {
		return nil, nil, "skill_runtime_unavailable"
	}
	if err != nil {
		return nil, nil, "skill_runtime_failed"
	}
	code := ""
	if result.Error != "" || result.ExitCode != 0 {
		code = "skill_script_failed"
	}
	value := map[string]any{"exitCode": result.ExitCode,
		"stdout":       result.Stdout,
		"diagnostic":   result.Error,
		"runtimeImage": result.Image}
	return value, result.Files, code
}
func (s *Service) skillRuntimeInput(ctx context.Context, r Run, ref skillInputRef) ([]byte, error) {
	if (ref.AssetID == "") == (ref.OutputID == "") {
		return nil, ErrInvalid
	}
	tx := s.DB.ORM.WithContext(ctx)
	if ref.OutputID != "" {
		var output skillOutput
		err := tx.First(&output, "id=? AND user_id=? AND session_id=?", ref.OutputID, r.UserID, r.SessionID).Error
		return output.Data, err
	}
	table := map[string]string{"image": "image_assets", "video": "video_assets", "audio": "audio_assets"}[ref.Kind]
	if table == "" || !validID(ref.AssetID) || s.Media == nil || s.Media.Storage == nil {
		return nil, ErrInvalid
	}
	authorized, err := scope.Resource(tx, r.UserID, table, ref.AssetID, scope.Read)
	if err != nil {
		return nil, err
	}
	var asset assets.Asset
	if err := tx.Table(table).First(&asset,
		"id=? AND scope_id=?",
		ref.AssetID,
		authorized.ID).Error; err != nil {
		return nil, err
	}
	if asset.ByteSize > 64<<20 {
		return nil, ErrInvalid
	}
	return s.Media.Storage.ReadObject(ctx, asset.StorageProfileID, asset.StorageKey)
}
func saveSkillOutputs(tx *gorm.DB, r Run, step Step, files []skillruntime.File) ([]map[string]any, error) {
	links := []map[string]any{}
	if len(files) == 0 {
		return links, nil
	}
	policy, err := platform.Read(tx)
	if err != nil {
		return nil, err
	}
	for _, file := range files {
		if err := platform.UploadMedia(tx, r.UserID, policy.Policy, int64(len(file.Data))); err != nil {
			return nil, err
		}
		row := skillOutput{ID: id(), RunID: r.ID, SessionID: r.SessionID, UserID: r.UserID, StepID: step.ID,
			Path: file.Path, ByteSize: int64(len(file.Data)), Data: file.Data}
		if err := tx.Create(&row).Error; err != nil {
			return nil, err
		}
		links = append(links, map[string]any{"id": row.ID, "path": row.Path, "bytes": row.ByteSize,
			"url": fmt.Sprintf("/api/v1/agent/skill-outputs/%s", row.ID)})
	}
	return links, nil
}
func (s *Service) SkillOutput(ctx context.Context, user, outputID string) (string, []byte, error) {
	if !validID(outputID) {
		return "", nil, ErrInvalid
	}
	var row skillOutput
	err := s.DB.ORM.WithContext(ctx).First(&row, "id=? AND user_id=?", outputID, user).Error
	return row.Path, row.Data, lookup(err)
}

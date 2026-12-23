package agent

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func verifySkillOutputReads(t *testing.T, s *Service, r Run,
	call func(string, string, any) (json.RawMessage, error)) {
	t.Helper()
	ctx := context.Background()
	var snap snapshot
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
		t.Fatal(err)
	}
	contextLimit, outputLimit := 128000, 4096
	snap.Config.SupportsImages = true
	snap.Config.ContextWindow = &contextLimit
	snap.Config.MaxOutputTokens = &outputLimit
	sealed, err := s.Models.SealExecution(r.ID, snap)
	if err != nil {
		t.Fatal(err)
	}
	r.EncryptedSnapshot = sealed
	if err := s.DB.ORM.Model(&Run{}).Where("id=?", r.ID).Update("encrypted_snapshot", sealed).Error; err != nil {
		t.Fatal(err)
	}
	result, err := call("execute_skill_script", "preview-fixture", map[string]any{
		"language": "python",
		"source": "from PIL import Image\n" +
			"Image.new('RGB',(16,16),(20,80,220)).save('/workspace/out/preview.png')"})
	if err != nil || strings.Contains(string(result), `"isError":true`) {
		t.Fatal(string(result), err)
	}
	var output skillOutput
	if err := s.DB.ORM.Where("run_id=? AND path='preview.png'", r.ID).First(&output).Error; err != nil {
		t.Fatal(err)
	}
	marker := skillOutputImageMarker + output.ID
	if _, err := s.skillOutputPixels(ctx, r, marker); !errors.Is(err, ErrInvalid) {
		t.Fatal("unviewed output granted pixels", err)
	}
	// Owning an output in another session does not grant access here.
	other := r
	other.SessionID = id()
	if _, code := s.readSkillOutput(ctx, other,
		raw(map[string]any{"outputId": output.ID})); code != "skill_output_unavailable" {
		t.Fatal("cross-session output read", code)
	}
	other = r
	other.UserID = "different-owner"
	if _, code := s.readSkillOutput(ctx, other,
		raw(map[string]any{"outputId": output.ID})); code != "skill_output_unavailable" {
		t.Fatal("cross-account output read", code)
	}
	result, err = call("read_skill_output", "view-fixture", map[string]any{"outputId": output.ID, "viewImage": true})
	if err != nil || !strings.Contains(string(result), `"type":"image"`) {
		t.Fatal(string(result), err)
	}
	pixels, err := s.skillOutputPixels(ctx, r, marker)
	if err != nil || !strings.HasPrefix(pixels, "data:image/jpeg;base64,") {
		t.Fatal("authorized image unavailable", err)
	}
	body := map[string]json.RawMessage{"messages": raw([]any{map[string]any{"role": "user", "content": []any{
		map[string]any{"type": "image_url", "image_url": map[string]string{
			"url": "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString([]byte(marker))}},
	}}})}
	if err := s.resolveVision(ctx, r, snap, body); err != nil {
		t.Fatal("vision dispatch", err)
	}
	if strings.Contains(string(body["messages"]), base64.StdEncoding.EncodeToString([]byte(marker))) {
		t.Fatal("marker was not resolved to real pixels")
	}
	// The server rejects a marker even if the caller knows an unrelated output's ID.
	if _, err := s.skillOutputPixels(ctx, other, marker); err == nil {
		t.Fatal("cross-owner pixel resolution")
	}
	result, err = call("inspect_skill_media", "probe-fixture", map[string]any{"kind": "image", "outputId": output.ID})
	if err != nil || strings.Contains(string(result), `"isError":true`) {
		t.Fatal(string(result), err)
	}
	result, err = call("read_skill_output", "list-fixture", map[string]any{})
	if err != nil || !strings.Contains(string(result), "preview.jpg") {
		t.Fatal(string(result), err)
	}
	result, err = call("save_session_file", "unicode-fixture", map[string]any{
		"path": "transcript.txt", "content": "你好🌟世界"})
	if err != nil {
		t.Fatal(err)
	}
	output = skillOutput{}
	if err := s.DB.ORM.Where("run_id=? AND path='transcript.txt'", r.ID).First(&output).Error; err != nil {
		t.Fatal(err)
	}
	result, err = call("read_skill_output", "read-fixture", map[string]any{
		"outputId": output.ID, "offset": 1, "limit": 2})
	if err != nil || !strings.Contains(string(result), "好🌟") {
		t.Fatal(string(result), err)
	}
}

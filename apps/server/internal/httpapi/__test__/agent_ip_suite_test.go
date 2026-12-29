package httpapitest

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"opengencanvas.local/server/internal/agent"
)

// Simulate the original premature stop. Only completion feedback can trigger the
// next image. A deliberately stubborn model still cannot finish the whole suite.
func (f *imageAcceptanceHTTP) ipReply(messages []harnessChatMessage, calls int) (map[string]any, string) {
	limited, corrected, full := false, false, false
	var files []string
	var first string
	resume := false
	for _, msg := range messages {
		if msg.Role == "user" && bytes.Contains(msg.Content, []byte("继续")) &&
			!bytes.Contains(msg.Content, []byte("Historical")) {
			resume = true
		}
		if msg.Role == "user" && bytes.Contains(msg.Content, []byte("补齐全套")) {
			full = true
		}
		if msg.Role == "user" && bytes.Contains(msg.Content, []byte("只做一张")) {
			limited = true
		}
		if msg.Role != "system" && bytes.Contains(msg.Content, []byte("no accepted delivery check")) {
			corrected = true
		}
		if msg.Role == "tool" {
			var text string
			var result struct {
				Request agent.MediaRequest
				Files   []struct{ ID string }
			}
			if json.Unmarshal(msg.Content, &text) == nil && json.Unmarshal([]byte(text), &result) == nil {
				if first == "" {
					first = result.Request.ID
				}
				for _, file := range result.Files {
					files = append(files, file.ID)
				}
			}
		}
	}
	if resume {
		if calls == 0 {
			return imageHarnessToolCall(
				0,
				"check_ip_delivery",
				map[string]any{"scope": "blocked", "reason": "保留已生成素材，仍缺应用项", "items": []any{}},
			), "tool_calls"
		}
		return map[string]any{"content": "已保留已有成果。"}, "stop"
	}
	if full && calls > 0 && (calls > 1 || corrected) {
		sections := []string{
			"ip-consistency-lock",
			"brand-color-type-system",
			"logo-lockup",
			"vi-mockup",
			"packaging-design",
			"sticker-pack",
			"social-avatar-cover",
			"ip-scene-poster",
			"merch-design",
			"holiday-campaign",
			"brand-guidelines",
		}
		// Synthetic SVG files exercise receipt handling, not the quality of artwork.
		assets := append(append([]string{}, sections...), "sticker-wave", "sticker-smile", "banner", "cover")
		if calls <= len(assets) {
			var batch []any
			for i := calls - 1; i < min(calls+3, len(assets)); i++ {
				name := assets[i]
				path, content := name+".svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"><text>"+name+"</text></svg>"
				if name == "brand-guidelines" {
					path, content = "brand-guidelines.md", "# IP 资产索引\n"+strings.Join(sections, "\n")
				}
				entry := imageHarnessToolCall(
					i+1,
					"save_session_file",
					map[string]any{"path": path, "content": content},
				)
				call := entry["tool_calls"].([]any)[0].(map[string]any)
				call["index"] = len(batch)
				batch = append(batch, call)
			}
			return map[string]any{"tool_calls": batch}, "tool_calls"
		}
		if calls == 1+len(assets) && len(files) == len(assets) {
			items := []map[string]any{{"section": "ip-character-sheet", "id": first}}
			for i, section := range sections {
				item := map[string]any{"section": section, "id": files[i]}
				switch section {
				case "sticker-pack":
					item["stickerCount"] = 2
					item["exports"] = files[11:13]
				case "social-avatar-cover":
					item["exports"] = files[13:15]
				}
				items = append(items, item)
			}
			return imageHarnessToolCall(
				calls,
				"check_ip_delivery",
				map[string]any{"scope": "full", "reason": "", "items": items},
			), "tool_calls"
		}
		return map[string]any{"content": "已核对全套成果。"}, "stop"
	}
	if calls == 0 || (!limited && calls == 1 && corrected) {
		prompt := "小麋鹿角色设定"
		if calls == 1 {
			prompt = "小麋鹿动作对照"
		}
		return imageHarnessToolCall(
			calls,
			"ogc_create_media",
			map[string]any{"kind": "image", "modelId": f.selection.ID, "prompt": prompt},
		), "tool_calls"
	}
	if limited && calls == 1 {
		return imageHarnessToolCall(
			calls,
			"check_ip_delivery",
			map[string]any{
				"scope":  "selected",
				"reason": "只做一张设定图",
				"items":  []map[string]string{{"section": "ip-character-sheet", "id": first}},
			},
		), "tool_calls"
	}
	return map[string]any{"content": "小麋鹿角色设定图已生成。"}, "stop"
}

func exerciseIPSuite(t *testing.T, f *imageAcceptanceHTTP) {
	type catalogResponse struct {
		Skills []struct{ ID, Revision string }
	}
	catalog := imageHarnessJSON[catalogResponse](t, f, "GET", "/api/v1/agent/skills", nil, 200)
	for _, tc := range []struct {
		id, text, status string
		count            int32
	}{
		{"a6e00000-0000-4000-8100-000000000081", "给我生成一个小麋鹿的 ip", "blocked", 2},
		{"a6e00000-0000-4000-8100-000000000082", "给我生成小麋鹿，只做一张设定图", "succeeded", 1},
		{"a6e00000-0000-4000-8100-000000000083", "给我生成小麋鹿，补齐全套", "succeeded", 1},
	} {
		before := f.posts.Load()
		in := f.input(tc.id, tc.text, nil)
		for _, skill := range catalog.Skills {
			if skill.ID == "brand-ip-suite" {
				in.SkillID, in.SkillRevision = skill.ID, skill.Revision
			}
		}
		if in.SkillRevision == "" {
			t.Fatal("IP suite unavailable")
		}
		run := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", in, 202)
		detail := f.waitRun(t, "/api/v1/agent/runs/"+run.ID, tc.status)
		if tc.status == "blocked" && detail.Run.ErrorCode != "agent_ip_suite_incomplete" {
			t.Fatal(detail.Run.ErrorCode)
		}
		rows := f.media(t, run.SessionID, "")
		if f.posts.Load()-before != tc.count || len(rows) != int(tc.count) {
			t.Fatalf("wrong generation count for %s: %d", tc.text, len(rows))
		}
		if tc.status == "blocked" {
			next := f.input("a6e00000-0000-4000-8100-000000000084", "继续", nil)
			next.SessionID, next.ExpectedRevision = run.SessionID, run.Turn
			restarted := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", next, 202)
			replay := imageHarnessJSON[agent.Run](t, f, "POST", "/api/v1/agent/runs", next, 202)
			if restarted.SkillID != in.SkillID || replay.ID != restarted.ID {
				t.Fatal("continuation lost suite or idempotency")
			}
			f.waitRun(t, "/api/v1/agent/runs/"+restarted.ID, "blocked")
			if f.posts.Load()-before != tc.count {
				t.Fatal("existing media regenerated on resume")
			}
		}
		if len(rows) == 2 && rows[0].Prompt == rows[1].Prompt {
			t.Fatal("first sheet repeated")
		}
	}
}

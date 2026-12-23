package agent

import (
	"bytes"
	"encoding/json"
	"gorm.io/gorm"
	"strings"
	"testing"
)

func TestIPSuiteDatabase(t *testing.T) {
	f := newOrchestrationFixture(t)
	db := f.s.DB.ORM
	root := func(text string) Run {
		r := f.root(t, text)
		r.SkillID = "brand-ip-suite"
		var snap snapshot
		requireOrchestration(t, f.s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap))
		snap.SkillID = r.SkillID
		snap.IPReview = true
		var err error
		r.EncryptedSnapshot, err = f.s.Models.SealExecution(r.ID, snap)
		requireOrchestration(t, err)
		requireOrchestration(
			t,
			db.Model(&r).
				Updates(
					map[string]any{"skill_id": r.SkillID, "encrypted_snapshot": r.EncryptedSnapshot},
				).Error,
		)
		return r
	}
	stop := func(r Run) {
		msg := assistantMessage{Role: "assistant", StopReason: "stop", Content: []block{{Type: "text", Text: "角色已生成"}}}
		requireOrchestration(t, f.s.message(db, r.ID, "assistant", raw(msg), msg))
	}
	review := func(r Run, scope, reason string, items []map[string]string, ok bool) {
		t.Helper()
		result := f.call(t, r, ipReview, map[string]any{"scope": scope, "reason": reason, "items": items})
		if bytes.Contains(result, []byte(`"isError":true`)) == ok {
			t.Fatal(string(result))
		}
	}
	finish := func(r Run, want string) {
		t.Helper()
		requireOrchestration(t, db.Transaction(func(tx *gorm.DB) error {
			var err error
			r, err = lockRun(tx, r.ID)
			if err != nil {
				return err
			}
			return f.s.finishTx(tx, &r, "")
		}))
		if r.Status != want {
			t.Fatal(r.Status, r.ErrorCode)
		}
	}
	text := "给我生成一个小麋鹿的 ip"
	r := root(text)
	stop(r)
	one, err := f.s.checkCompletion(f.ctx, r.ID)
	requireOrchestration(t, err)
	again, err := f.s.checkCompletion(f.ctx, r.ID)
	requireOrchestration(t, err)
	if !bytes.Equal(one, again) || !strings.Contains(string(one), ipReview) {
		t.Fatal(string(one))
	}
	stop(r)
	_, err = f.s.checkCompletion(f.ctx, r.ID)
	requireOrchestration(t, err)
	stop(r)
	if _, err = f.s.checkCompletion(f.ctx, r.ID); err == nil || err.Error() != ipIncomplete {
		t.Fatal("unbounded repair", err)
	}
	finish(r, "blocked")

	r = root(text)
	var items []map[string]string
	for _, section := range ipSections {
		result := f.call(
			t,
			r,
			"save_session_file",
			map[string]any{
				"path":    section + ".svg",
				"content": "<svg xmlns=\"http://www.w3.org/2000/svg\"><title>" + section + "</title></svg>",
			},
		)
		var file skillOutput
		if err := db.Where("run_id=? AND path=?", r.ID, section+".svg").First(&file).Error; err != nil {
			t.Fatal(err, string(result))
		}
		items = append(items, map[string]string{"section": section, "id": file.ID})
	}
	review(r, "full", "", items[:1], false)
	review(r, "selected", text, items[:1], false)
	review(r, "selected", "只做一张", items[:1], false)
	original := items[5]["id"]
	items[5]["id"] = items[0]["id"]
	review(r, "full", "", items, false)
	items[5]["id"] = original
	review(r, "full", "", items, true)
	// The historical snapshot above retains its original receipt contract.
	// The new edition rejects those same boards until usable exports exist.
	var suite ipDelivery
	requireOrchestration(t, json.Unmarshal(raw(map[string]any{"scope": "full", "items": items}), &suite))
	checkExports := func(want bool) {
		t.Helper()
		_, code, err := checkIPDelivery(db, r, snapshot{IPDeliveryVersion: 2}, raw(suite))
		if err != nil || (code == "") != want {
			t.Fatal("export review", code, err)
		}
	}
	checkExports(false)
	file := func(path, content string) string {
		t.Helper()
		f.call(t, r, "save_session_file", map[string]any{"path": path, "content": content})
		var saved skillOutput
		requireOrchestration(t, db.Where("run_id=? AND path=?", r.ID, path).First(&saved).Error)
		return saved.ID
	}
	for i := range suite.Items {
		item := &suite.Items[i]
		switch item.Section {
		case "sticker-pack", "social-avatar-cover":
			for _, part := range []string{"a", "b"} {
				path := item.Section + part + ".svg"
				item.Exports = append(item.Exports, file(path, "<svg><title>"+path+"</title></svg>"))
			}
			if item.Section == "sticker-pack" {
				item.StickerCount = len(item.Exports)
			}
		case "brand-guidelines":
			item.ID = file("handbook.md", "# Hand-off and file index")
		}
	}
	checkExports(true)
	suite.Items[6].StickerCount++
	checkExports(false)
	suite.Items[6].StickerCount--
	suite.Items[7].Exports[0] = suite.Items[6].Exports[0]
	checkExports(false)
	review(r, "full", "", items, true)
	finish(r, "succeeded")
	other := root("只做一张设定图")
	review(other, "selected", "只做一张", items[:1], false)
	review(other, "blocked", "缺少可用素材", []map[string]string{}, true)
	finish(other, "blocked")
	advice := root("怎么使用这套技能？")
	review(advice, "advice", "", []map[string]string{}, true)
	finish(advice, "succeeded")
}

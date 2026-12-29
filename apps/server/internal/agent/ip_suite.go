package agent

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

const ipIncomplete = "agent_ip_suite_incomplete"
const ipReview = "check_ip_delivery"

var ipSections = []string{
	"ip-character-sheet", "ip-consistency-lock", "brand-color-type-system", "logo-lockup",
	"vi-mockup", "packaging-design", "sticker-pack", "social-avatar-cover",
	"ip-scene-poster", "merch-design", "holiday-campaign", "brand-guidelines",
}

type ipDelivery struct {
	Scope  string `json:"scope"`
	Reason string `json:"reason"`
	Items  []struct {
		Section      string   `json:"section"`
		ID           string   `json:"id"`
		Exports      []string `json:"exports,omitempty"`
		StickerCount int      `json:"stickerCount,omitempty"`
	} `json:"items"`
}

func ipReviewDefinition(version int) toolDefinition {
	item := object(map[string]any{
		"section": map[string]any{"type": "string", "enum": ipSections},
		"id": map[string]any{
			"type":   "string",
			"format": "uuid",
			"description": "Saved media request ID, attached image node ID, session file ID or draft " +
				"artifactId. Reuse existing results.",
		},
	}, "section", "id")
	if version >= 2 {
		props := item["properties"].(map[string]any)
		props["stickerCount"] = map[string]any{
			"type":    "integer",
			"minimum": 2,
			"maximum": 64,
			"description": "For a full sticker-pack, number of individual expressions on the sheet. Include " +
				"one distinct export per expression.",
		}
		props["exports"] = map[string]any{
			"type":     "array",
			"maxItems": 64,
			"items":    map[string]any{"type": "string", "format": "uuid"},
			"description": "Full scope: sticker-pack primary is the sheet, exports are all individual " +
				"stickers. Social primary is avatar, exports are banner and cover. Logo primary or " +
				"export must be the reusable SVG master. Handbook primary is a downloadable PDF, " +
				"HTML or Markdown file with asset index.",
		}
	}
	return toolDefinition{ipReview, "核对 IP 成果",
		"Call before ending the IP suite. Default full for creating one character: deliver " +
			"all 12 sections. A single character is not a single deliverable. Use selected only " +
			"for explicitly limited work, advice only for a non-production question, blocked " +
			"only for a real obstacle. Continue missing work within approvals and budget. Never " +
			"recreate a saved or pending result.",
		object(map[string]any{
			"scope": map[string]any{"type": "string", "enum": []string{"full", "selected", "advice", "blocked"}},
			"reason": map[string]any{
				"type":      "string",
				"maxLength": 500,
				"description": "For selected quote the user's exact limiting words. For blocked explain the " +
					"constraint and outstanding work. Otherwise use an empty string.",
			},
			"items": map[string]any{
				"type":     "array",
				"maxItems": 12,
				"items":    item,
				"description": "One real primary result per delivered section. Provide distinct saved visuals for " +
					"each application, a separate character sheet and handbook. Consistency notes and " +
					"palette may share a board. Empty for advice. For blocked list available results.",
			},
		}, "scope", "reason", "items"),
	}
}

// Counting characters ("一个 IP") does not limit the deliverables to a sheet.
// Explicit answers to a scope question are also accepted, in any language.
var sheetLimit = regexp.MustCompile(
	`(?i)只|仅|先|单张|一张|1张|设定图|设定板|三视图|立绘|角色图|形象图|单独|局部|修改|调整|换成|不要|不用|到此|only|just|first|` +
		`one (image|sheet)|character sheet|turnaround|revise|edit`,
)

// Scope changes must come from this turn, including the user's answers to questions.
func ipScopeQuoted(tx *gorm.DB, r Run, quote string, sheetOnly bool) (bool, error) {
	if quote == "" {
		return false, nil
	}
	var msg Message
	if err := tx.Where("run_id=? AND role='user'", r.ID).First(&msg).Error; err != nil {
		return false, err
	}
	var input struct {
		Text string `json:"text"`
	}
	if err := json.Unmarshal(msg.Content, &input); err != nil {
		return false, err
	}
	if !ipResumeRequest(input.Text) && strings.Contains(input.Text, quote) &&
		(!sheetOnly || sheetLimit.MatchString(quote)) {
		return true, nil
	}
	var answers []Interaction
	if err := tx.Where("run_id=? AND user_id=? AND status='answered'", r.ID, r.UserID).
		Find(&answers).Error; err != nil {
		return false, err
	}
	for _, a := range answers {
		if ipAnswerContains(a, quote) {
			return true, nil
		}
	}
	return false, nil
}

func ipAnswerContains(a Interaction, quote string) bool {
	for _, answer := range a.Answers {
		if strings.Contains(answer.Text, quote) {
			return true
		}
		for _, q := range a.Questions {
			if q.ID != answer.QuestionID {
				continue
			}
			for _, option := range q.Options {
				if slices.Contains(answer.OptionIDs, option.ID) && strings.Contains(option.Label, quote) {
					return true
				}
			}
		}
	}
	return false
}

// A canvas node and a generation request can refer to the same image.
// Compare the underlying asset when checking for duplicate deliverables.
type ipResult struct{ ID, Kind, Asset, Path string }

func ipEvidence(tx *gorm.DB, r Run, ids []string) (map[string]ipResult, error) {
	found := map[string]ipResult{}
	if len(ids) == 0 {
		return found, nil
	}
	var rows []ipResult
	err := tx.Raw(`SELECT m.id::text AS id,'visual' AS kind,a.id::text AS asset,'' AS path
 FROM agent_media_requests m
 JOIN agent_steps s ON s.id=m.step_id AND s.run_id=m.run_id
 JOIN image_tasks t ON t.id=m.generation_task_id AND t.status='succeeded'
 JOIN image_assets a ON a.task_id=t.id
 WHERE m.session_id=? AND m.user_id=? AND m.kind='image' AND m.id IN ? AND s.status='completed' AND s.outcome='success'
 AND (m.canvas_id IS NULL OR EXISTS (SELECT 1 FROM canvas_nodes n WHERE n.canvas_id=m.canvas_id
 AND n.id=m.canvas_node_id AND n.data->>'assetId'=a.id::text))
 UNION ALL SELECT n.id::text,'visual',a.id::text,'' FROM canvas_nodes n
 JOIN canvases c ON c.id=n.canvas_id JOIN image_assets a ON a.id::text=n.data->>'assetId'
 WHERE c.id=NULLIF(?,'')::uuid AND c.owner_id=? AND c.scope_id=? AND n.type='image' AND n.id IN ?
 UNION ALL SELECT id::text,CASE WHEN lower(path) ~ '[.](png|jpg|jpeg|webp|svg|pdf|gif|avif|html)$'`+
		` THEN 'visual' ELSE 'file' END,md5(data),path
 FROM agent_skill_outputs WHERE session_id=? AND user_id=? AND byte_size>0 AND id IN ?
 UNION ALL SELECT id::text,'draft',id::text,'' FROM agent_artifacts WHERE session_id=? AND id IN ?`,
		r.SessionID,
		r.UserID,
		ids,
		runCanvasID(r),
		r.UserID,
		scope.PersonalID(r.UserID),
		ids,
		r.SessionID,
		r.UserID,
		ids,
		r.SessionID,
		ids,
	).Scan(&rows).Error
	for _, row := range rows {
		found[row.ID] = row
	}
	return found, err
}

func checkIPDelivery(tx *gorm.DB, r Run, snap snapshot, args json.RawMessage) (any, string, error) {
	var in ipDelivery
	if decodeArgs(args, &in) != nil || in.Items == nil || len(in.Items) > len(ipSections) {
		return nil, "invalid_tool_arguments", nil
	}
	in.Reason = strings.TrimSpace(in.Reason)
	missing := func(reason string) (any, string, error) {
		return map[string]any{"error": ipIncomplete, "next": reason}, ipIncomplete, nil
	}
	switch in.Scope {
	case "advice", "selected", "blocked", "full":
	default:
		return nil, "invalid_tool_arguments", nil
	}
	problem, err := checkIPScope(tx, r, snap, in)
	if err != nil {
		return nil, "", err
	}
	if problem != "" {
		return missing(problem)
	}
	sections, ids, ok := ipDeliveryReferences(in)
	if !ok {
		return nil, "invalid_tool_arguments", nil
	}
	if in.Scope == "full" {
		var absent []string
		for _, section := range ipSections {
			if sections[section] == "" {
				absent = append(absent, section)
			}
		}
		if len(absent) > 0 {
			return missing("Continue these sections using saved references: " + strings.Join(absent, ", "))
		}
	}
	evidence, err := ipEvidence(tx, r, ids)
	if err != nil {
		return nil, "", err
	}
	for _, item := range in.Items {
		if evidence[item.ID].Asset == "" {
			return missing(
				"No verified result in this session for " + item.Section +
					". Check saved IDs before generating anything.",
			)
		}
	}
	if in.Scope == "full" {
		if reason := ipFullProblem(in, sections, evidence, snap.IPDeliveryVersion); reason != "" {
			return missing(reason)
		}
	}
	return in, "", nil
}

func checkIPScope(tx *gorm.DB, r Run, snap snapshot, in ipDelivery) (string, error) {
	switch in.Scope {
	case "advice":
		var n int64
		if err := tx.Model(&MediaRequest{}).Where("run_id=?", r.ID).Count(&n).Error; err != nil {
			return "", err
		}
		if n != 0 || len(in.Items) != 0 || snap.IPSourceRunID != "" {
			return "Media was requested. Check the requested deliverables.", nil
		}
	case "selected":
		ok, err := ipScopeQuoted(tx, r, in.Reason, len(in.Items) == 1 && in.Items[0].Section == "ip-character-sheet")
		if err != nil {
			return "", err
		}
		if !ok && snap.IPSourceRunID != "" {
			origin := Run{ID: snap.IPSourceRunID, UserID: r.UserID}
			ok, err = ipScopeQuoted(
				tx,
				origin,
				in.Reason,
				len(in.Items) == 1 && in.Items[0].Section == "ip-character-sheet",
			)
			if err != nil {
				return "", err
			}
		}
		if !ok || len(in.Items) == 0 || (snap.IPDeliveryVersion >= 2 && ipResumeRequest(in.Reason)) {
			return "Quote the user's explicit limitation and provide the selected results. One " +
				"character alone means the full suite.", nil
		}
	case "blocked":
		if in.Reason == "" {
			return "Explain the actual obstacle and remaining work.", nil
		}
	}

	return "", nil
}

func ipDeliveryReferences(in ipDelivery) (map[string]string, []string, bool) {
	sections := map[string]string{}
	ids := []string{}
	for _, item := range in.Items {
		if !slices.Contains(ipSections, item.Section) || sections[item.Section] != "" || !validID(item.ID) {
			return nil, nil, false
		}
		sections[item.Section] = item.ID
		ids = append(ids, item.ID)
		if len(item.Exports) > 64 {
			return nil, nil, false
		}
		for _, export := range item.Exports {
			if !validID(export) {
				return nil, nil, false
			}
			ids = append(ids, export)
		}
	}

	return sections, ids, true
}

func ipFullProblem(in ipDelivery, sections map[string]string, evidence map[string]ipResult, version int) string {
	// The identity notes and palette can share a board. Independently usable
	// applications and the handbook need their own saved results.
	used := map[string]bool{}
	for _, section := range ipSections {
		if section == "ip-consistency-lock" || section == "brand-color-type-system" {
			continue
		}
		result := evidence[sections[section]]
		if used[result.Asset] {
			return "Provide a separate saved deliverable for " + section +
				". Extract existing work where possible."
		}
		if section != "brand-guidelines" && result.Kind != "visual" {
			return "Provide the saved visual for " + section + ". A text brief alone is insufficient."
		}
		used[result.Asset] = true
	}
	if version >= 2 {
		return ipExportProblem(in, evidence)
	}
	return ""
}

func ipExportProblem(in ipDelivery, evidence map[string]ipResult) string {
	used := map[string]bool{}
	for _, item := range in.Items {
		used[evidence[item.ID].Asset] = true
	}
	for _, item := range in.Items {
		primary := evidence[item.ID]
		vector := strings.HasSuffix(strings.ToLower(primary.Path), ".svg")
		for _, id := range item.Exports {
			part := evidence[id]
			if used[part.Asset] || part.Kind != "visual" || strings.EqualFold(filepath.Ext(part.Path), ".pdf") ||
				strings.EqualFold(filepath.Ext(part.Path), ".html") {
				return "Provide a distinct saved visual for each export of " + item.Section
			}
			used[part.Asset] = true
			vector = vector || strings.HasSuffix(strings.ToLower(part.Path), ".svg")
		}
		switch item.Section {
		case "sticker-pack":
			if item.StickerCount < 2 || item.StickerCount != len(item.Exports) {
				return "Count the expressions on the sheet and supply one saved export per expression."
			}
		case "social-avatar-cover":
			if len(item.Exports) < 2 {
				return "Supply the separate banner and cover in exports for " + item.Section
			}
		case "logo-lockup":
			if !vector {
				return "Supply the saved SVG logo master."
			}
		case "brand-guidelines":
			switch strings.ToLower(filepath.Ext(primary.Path)) {
			case ".pdf", ".html", ".md":
			default:
				return "Save the handbook and asset index as a downloadable PDF, HTML or Markdown file."
			}
		}
	}
	return ""
}

func (s *Service) ipReviewState(tx *gorm.DB, r Run) (string, error) {
	if r.SkillID != "brand-ip-suite" || r.ParentRunID != nil {
		return "off", nil
	}
	var snap snapshot
	if err := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); err != nil {
		return "", err
	}
	if !snap.IPReview {
		return "off", nil
	}
	var step Step
	err := tx.Where("run_id=? AND kind='tool' AND name=?", r.ID, ipReview).Order("id DESC").First(&step).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "missing", nil
	}
	if err != nil {
		return "", err
	}
	if step.Status != "completed" || step.Outcome != "success" {
		return "missing", nil
	}
	var receipt struct {
		Details ipDelivery `json:"details"`
	}
	if json.Unmarshal(step.Result, &receipt) != nil {
		return "missing", nil
	}
	if receipt.Details.Scope == "blocked" {
		return "blocked", nil
	}
	// A later production action invalidates an earlier scope check.
	var later int64
	if err := tx.Model(&Step{}).
		Where(
			"run_id=? AND id>? AND kind='tool' AND name IN ?",
			r.ID,
			step.ID,
			[]string{
				snap.builtInText(createMediaTool),
				snap.builtInText(createMediaBatchTool),
				"execute_skill_script",
				"save_session_file",
				"save_creative_draft",
				"request_user_input",
			},
		).Count(&later).Error; err != nil {
		return "", err
	}
	if later > 0 {
		return "missing", nil
	}
	// Recheck live node bindings if the canvas changed after the tool receipt.
	_, code, err := checkIPDelivery(tx, r, snap, raw(receipt.Details))
	if err != nil {
		return "", err
	}
	if code != "" {
		return "missing", nil
	}
	return "verified", nil
}

func ipCompletionFeedback(tx *gorm.DB, r Run) (json.RawMessage, error) {
	last, err := lastAssistant(tx, r.ID)
	if err != nil {
		return nil, err
	}
	var msg assistantMessage
	if json.Unmarshal(last.Content, &msg) != nil || msg.StopReason != "stop" {
		return nil, ErrInvalid
	}
	var rows []harnessFeedback
	if err := tx.Where("run_id=?", r.ID).Find(&rows).Error; err != nil {
		return nil, err
	}
	reply := func(text string) json.RawMessage { return raw(map[string]any{"complete": false, "feedback": text}) }
	for _, row := range rows {
		if row.AfterMessageID == last.ID {
			return reply(row.Feedback), nil
		}
	}
	if len(rows) >= 2 {
		return nil, errors.New(ipIncomplete)
	}
	feedback := "The IP suite has no accepted delivery check. One character sheet is only the first " +
		"stage for a general IP request. Reuse saved work, continue the missing sections " +
		"within permissions and budget, then call check_ip_delivery. Respect explicit " +
		"narrower requests. For advice use advice. If genuinely blocked, record blocked and " +
		"explain what remains. Never repeat a pending or uncertain operation."
	row := harnessFeedback{
		RunID:          r.ID,
		AfterMessageID: last.ID,
		RootRunID:      runBudgetID(r),
		Feedback:       feedback,
		CreatedAt:      time.Now().UTC(),
	}
	return reply(feedback), tx.Create(&row).Error
}

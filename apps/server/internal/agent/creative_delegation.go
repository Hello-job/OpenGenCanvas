package agent

import (
	"encoding/json"
	"errors"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	creativeDelegationVersion = 1
	creativeChildRuntime      = "pi-1.4.0:short-drama-delegation-v1"
	characterAgent            = "character_design"
	storyboardAgent           = "storyboard"
)

const shortDramaDelegationPrompt = `
For short-drama production, use delegate_short_drama for a requested character package or storyboard ` +
	`when its inputs are ready.
For new or revised characters, delegate one coherent cast or the requested subset as character_design. Include the story
direction, intended cast size, confirmed canon and revision scope. ` +
	`Pass saved character drafts as sourceArtifactIds when revising.
Reuse finished work that satisfies the user's scope. Write or obtain the script before delegating storyboard.
For storyboard, first save the actual target script in this session with save_creative_draft if it does not already have
an artifact ID. Pass that scriptArtifactId and any relevant saved character or reference briefs. ` +
	`Work by episode or scene.
When both jobs are requested and can use existing inputs independently, issue both delegate_short_drama
calls together in ONE assistant message, adjacent, to run in parallel. If the storyboard depends on the
new cast, first review and adopt that cast, then pass its artifact ID to the storyboard.
Review the returned draft against the user request and use adopt_short_drama_draft to save an approved result.
Use its returned artifact ID for the next stage. A child cannot save to your session or alter a previous version.
Only delegate steps needed for this turn. A request for a single character or storyboard edit does not authorize
re-running other stages. Reuse existing image tools for character references ` +
	`and existing media approvals for generation.
Keep canon and asset references consistent. Identify dependencies affected by a revision without replacing their media.
`

func creativeRole(role string) bool {
	return role == characterAgent || role == storyboardAgent
}

func creativeChild(r Run) bool {
	return r.ParentRunID != nil && creativeRole(r.AgentID)
}

func canDelegateCreative(snap snapshot, r Run) bool {
	return r.AgentID == "main" && r.ParentRunID == nil && snap.OrchestrationVersion == orchestrationVersion &&
		snap.CreativeDelegationVersion == creativeDelegationVersion
}

func shortDramaScope(skillID, request string) bool {
	if strings.Contains(skillID, "short-drama") || skillID == "mm-novel-to-drama-production" {
		return true
	}
	request = strings.ToLower(request)
	for _, marker := range []string{
		"短剧", "漫剧", "short drama", "short-drama", "micro drama", "micro-drama", "vertical drama",
	} {
		if strings.Contains(request, marker) {
			return true
		}
	}
	return false
}

type creativeDelegationInput struct {
	Role              string   `json:"role"`
	Title             string   `json:"title"`
	Brief             string   `json:"brief"`
	ScriptArtifactID  string   `json:"scriptArtifactId"`
	SourceArtifactIDs []string `json:"sourceArtifactIds"`
}

func creativeDelegationDefinitions() []toolDefinition {
	artifactID := map[string]any{"type": "string", "format": "uuid"}
	return []toolDefinition{
		{"delegate_short_drama", "委派短剧子任务",
			"Delegate character design or a shot list within the user's current short-drama scope. " +
				"For storyboard, supply the immutable saved scriptArtifactId from this session. " +
				"Optional sourceArtifactIds are saved drafts from this session only. Include canon, constraints " +
				"and the exact requested scope in brief. Waits for the same child; review its draft before adopting.",
			object(map[string]any{
				"role":  map[string]any{"type": "string", "enum": []string{characterAgent, storyboardAgent}},
				"title": textSchema(100), "brief": textSchema(12000), "scriptArtifactId": artifactID,
				"sourceArtifactIds": map[string]any{"type": "array", "maxItems": 6, "items": artifactID},
			}, "role", "title", "brief")},
		{"adopt_short_drama_draft", "采用短剧草稿",
			"After checking a successful child's draft for this run, save it as a new immutable artifact " +
				"in the main session. Repeating adoption returns the same artifact ID.",
			object(map[string]any{"delegationId": artifactID}, "delegationId")},
	}
}

func (in creativeDelegationInput) valid() bool {
	return creativeRole(in.Role) && validCreativeText(in.Title, 100) &&
		validCreativeText(in.Brief, 12000) && len(in.Brief) <= 24000 &&
		len(in.SourceArtifactIDs) <= 6 &&
		((in.Role == storyboardAgent && validID(in.ScriptArtifactID)) ||
			(in.Role == characterAgent && in.ScriptArtifactID == ""))
}

func (s *Service) creativeAssignment(parent Run, step Step, args json.RawMessage) assignment {
	var in creativeDelegationInput
	if decodeArgs(args, &in) != nil || !in.valid() {
		return assignment{}
	}
	in.Title, in.Brief = strings.TrimSpace(in.Title), strings.TrimSpace(in.Brief)
	if len(in.SourceArtifactIDs) == 0 {
		in.SourceArtifactIDs = nil
	}
	inputHash := hash([]any{"delegate_short_drama", in})
	return assignment{in.Role, inputHash, in.Brief, func(nested *gorm.DB) (Delegation, error) {
		return s.createCreativeDelegation(nested, parent, step, in, inputHash)
	}}

}

func (s *Service) creativeDelegationTool(tx *gorm.DB, r *Run, step *Step, args json.RawMessage) (any, string, error) {
	plan := s.creativeAssignment(*r, *step, args)
	if plan.create == nil {
		return nil, "invalid_tool_arguments", nil
	}
	d, child, err := s.delegatedChild(tx, r, step, plan.key, plan.create)
	if err != nil {
		return delegationToolError(err)
	}
	result := creativeDelegationResult(d, child)
	if child.Status == "succeeded" {
		draft, err := delegatedCreativeArtifact(tx, d, child)
		if err != nil {
			return nil, "", err
		}
		result["draft"] = map[string]string{"title": draft.Title, "content": draft.Content}
	}
	return result, childOutcome(child), nil
}

func creativeDelegationResult(d Delegation, child Run) map[string]any {
	return map[string]any{"delegationId": d.ID, "childRunId": child.ID, "role": child.AgentID,
		"status": child.Status, "errorCode": child.ErrorCode, "complete": child.Status == "succeeded"}
}

func (s *Service) createCreativeDelegation(tx *gorm.DB, parent Run, step Step,
	in creativeDelegationInput, inputHash string,
) (Delegation, error) {
	snap, err := s.delegationSnapshot(tx, parent)
	if err != nil {
		return Delegation{}, err
	}
	if !canDelegateCreative(snap, parent) {
		return Delegation{}, ErrInvalid
	}
	sources, err := creativeSources(tx, parent, in)
	if err != nil {
		return Delegation{}, err
	}
	snap = isolatedChildSnapshot(snap)
	snap.RuntimeRevision = creativeChildRuntime
	snap.Instructions = creativeChildInstructions(in.Role)
	payload := string(raw(map[string]any{
		"brief": in.Brief, "scriptArtifactId": in.ScriptArtifactID, "sources": sources,
	}))
	if snap.Config.ContextWindow != nil &&
		len(payload)+len(snap.Instructions)+outputLimit(snap) > *snap.Config.ContextWindow {
		return Delegation{}, errCreativeInputLimit
	}
	d := Delegation{
		ID: id(), ParentRunID: parent.ID, StepID: step.ID, InputHash: inputHash, Title: in.Title, Brief: in.Brief,
	}
	err = s.persistDelegation(tx, parent, &d, snap, in.Role, payload)
	return d, err
}

var errCreativeInputLimit = errors.New("creative_input_limit")

type creativeSource struct {
	ID      string `json:"artifactId"`
	Title   string `json:"title"`
	Content string `json:"content"`
}

func creativeSources(tx *gorm.DB, parent Run, in creativeDelegationInput) ([]creativeSource, error) {
	ids := append([]string{}, in.SourceArtifactIDs...)
	if in.ScriptArtifactID != "" {
		ids = append([]string{in.ScriptArtifactID}, ids...)
	}
	sources := make([]creativeSource, 0, len(ids))
	seen := make(map[string]bool, len(ids))
	var size int
	for _, id := range ids {
		if !validID(id) || seen[id] {
			return nil, ErrInvalid
		}
		seen[id] = true
		var a Artifact
		if err := tx.First(&a, "id=? AND session_id=?", id, parent.SessionID).Error; err != nil {
			return nil, lookup(err)
		}
		size += len(a.Content)
		if size > 96*1024 {
			return nil, errCreativeInputLimit
		}
		sources = append(sources, creativeSource{ID: a.ID, Title: a.Title, Content: a.Content})
	}
	return sources, nil
}

func delegatedCreativeArtifact(tx *gorm.DB, d Delegation, child Run) (Artifact, error) {
	var draft Artifact
	if d.ProjectID != nil || d.DraftArtifactID == nil || !(creativeChild(child) || imageCrewChild(child)) {
		return draft, ErrNotFound
	}
	err := tx.First(&draft, "id=? AND run_id=? AND session_id=?", *d.DraftArtifactID, child.ID, child.SessionID).Error
	return draft, lookup(err)
}

func (s *Service) adoptCreativeDraft(tx *gorm.DB, r Run, args json.RawMessage) (any, string, error) {
	var in struct {
		DelegationID string `json:"delegationId"`
	}
	if decodeArgs(args, &in) != nil || !validID(in.DelegationID) {
		return nil, "invalid_tool_arguments", nil
	}
	var d Delegation
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		First(&d, "id=? AND parent_run_id=? AND project_id IS NULL", in.DelegationID, r.ID).Error; err != nil {
		return delegationToolError(lookup(err))
	}
	var child Run
	err := tx.First(&child, "id=? AND parent_run_id=? AND user_id=?", d.ChildRunID, r.ID, r.UserID).Error
	if err != nil {
		return delegationToolError(lookup(err))
	}
	if !creativeChild(child) {
		return nil, "agent_tool_not_allowed", nil
	}
	if child.Status != "succeeded" {
		return nil, "creative_draft_required", nil
	}
	draft, err := delegatedCreativeArtifact(tx, d, child)
	if err != nil {
		return delegationToolError(err)
	}
	adopted, err := persistAdoptedDraft(tx, r, d, draft)
	if err != nil {
		return nil, "", err
	}
	return savedCreativeResult(adopted, draft), "", nil
}

// Caller holds the parent run lock. The adopted copy belongs to the director's
// session, while the original remains private to the delegated run.
func persistAdoptedDraft(tx *gorm.DB, r Run, d Delegation, draft Artifact) (string, error) {
	if d.AdoptedArtifactID != nil {
		return *d.AdoptedArtifactID, nil
	}
	artifact := Artifact{ID: id(), SessionID: r.SessionID, RunID: r.ID, Title: draft.Title, Content: draft.Content}
	if err := tx.Create(&artifact).Error; err != nil {
		return "", err
	}
	return artifact.ID, tx.Model(&d).Update("adopted_artifact_id", artifact.ID).Error
}

func savedCreativeResult(id string, draft Artifact) map[string]any {
	return map[string]any{"artifactId": id, "title": draft.Title, "revision": hash(draft.Content), "saved": true}
}

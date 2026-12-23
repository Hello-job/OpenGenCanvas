package canvas

import (
	"context"
	"encoding/json"
	"reflect"
	"strings"

	"gorm.io/gorm"
)

// ScriptResult bridges the execution module and the canvas save boundary. It is
// generated from the accepted run's encrypted snapshot, never from client text.
type ScriptResult struct {
	CanvasID, NodeID string
	Base, Document   *ScriptDocument
	UpdatedShotIDs   []string
	InputBrief       string
}
type ScriptApply struct {
	NodeID    string `json:"nodeId"`
	RequestID string `json:"requestId"`
}

func (s *Service) ScriptInput(tx *gorm.DB, user, canvasID, nodeID string, revision, scriptRevision int64, access Access) (*ScriptDocument, error) {
	if err := s.PersonalContext(tx, user, canvasID); err != nil {
		return nil, err
	}

	row, err := lockCanvas(tx, user, canvasID, true)
	if err != nil {
		return nil, err
	}
	if err = checkAccess(tx, user, canvasID, access); err != nil {
		return nil, err
	}
	if row.Revision != revision {
		return nil, ErrConflict
	}
	var node nodeRow
	if err = tx.First(&node, "canvas_id=? AND id=?", canvasID, nodeID).Error; err != nil {
		return nil, lookupError(err)
	}
	var data Data
	if err = json.Unmarshal([]byte(node.Data), &data); err != nil {
		return nil, err
	}
	if node.Type != "script" || !ScriptDocumentOK(data.Script) {
		return nil, ErrInvalid
	}
	if data.Script.Revision != scriptRevision {
		return nil, ErrConflict
	}
	return data.Script, nil
}

func materializeScriptResult(result ScriptResult, node Node, nodes map[string]Node) (*ScriptDocument, error) {
	if node.Type != "script" || !reflect.DeepEqual(node.Data.Script, result.Base) {
		return nil, ErrConflict
	}
	raw, err := json.Marshal(result.Document)
	if err != nil {
		return nil, err
	}
	var doc ScriptDocument
	if err = json.Unmarshal(raw, &doc); err != nil {
		return nil, err
	}
	doc.Revision = result.Base.Revision + 1
	doc.Draft = nil
	changed, updated := map[string]bool{}, map[string]bool{}
	for _, id := range result.UpdatedShotIDs {
		updated[id] = true
	}
	for i, asset := range doc.Assets {
		if linked, exists := nodes[asset.ImageNodeID]; exists {
			current := ""
			if linked.Type == "image" && linked.Data.LayerComposition == nil {
				current = linked.Data.AssetID
			}
			if current != asset.AssetID {
				changed[asset.ID] = true
			}
			doc.Assets[i].AssetID = current
		}
	}
	for i, shot := range doc.Shots {
		if updated[shot.ID] {
			continue
		}
		for _, asset := range doc.Assets {
			if !changed[asset.ID] {
				continue
			}
			referenced := strings.Contains(shot.ImagePrompt, "@"+asset.Name) || strings.Contains(shot.VideoPrompt, "@"+asset.Name) || strings.Contains(shot.ImagePrompt, "@"+asset.ID) || strings.Contains(shot.VideoPrompt, "@"+asset.ID)
			for _, id := range shot.AssetIDs {
				referenced = referenced || id == asset.ID
			}
			if referenced {
				doc.Shots[i].Composed = false
				doc.Shots[i].ImagePromptState = "stale"
				doc.Shots[i].VideoPromptState = "stale"
				break
			}
		}
	}
	if !ScriptDocumentOK(&doc) {
		return nil, ErrInvalid
	}
	data := node.Data
	data.Script = &doc
	encoded, err := json.Marshal(data)
	if err != nil {
		return nil, err
	}
	if len(encoded) > 128*1024 {
		return nil, ErrInvalid
	}
	return &doc, nil
}

func (s *Service) PreviewScript(ctx context.Context, user string, result ScriptResult) (*ScriptDocument, error) {
	var doc *ScriptDocument
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := lockCanvas(tx, user, result.CanvasID, false); err != nil {
			return err
		}
		nodes, edges, err := readGraph(tx, result.CanvasID)
		if err != nil {
			return err
		}
		node, ok := nodes[result.NodeID]
		if !ok {
			return ErrNotFound
		}
		if err = scriptResultInputCurrent(result, node, nodes, edges); err != nil {
			return err
		}
		doc, err = materializeScriptResult(result, node, nodes)
		return err
	})
	return doc, err
}

func (s *Service) validateScriptApply(tx *gorm.DB, user, canvasID string, b Batch, nodes map[string]Node) error {
	op := b.ScriptApply
	if op == nil {
		return nil
	}
	if s.ScriptResult == nil || !validID(op.RequestID) || !validID(op.NodeID) || b.Name != nil || b.Viewport != nil || len(b.Nodes.Update) != 1 || len(b.Nodes.Create)+len(b.Nodes.Delete)+len(b.Edges.Create)+len(b.Edges.Update)+len(b.Edges.Delete) != 0 {
		return ErrInvalid
	}
	update := b.Nodes.Update[0]
	if update.ID != op.NodeID || update.Changes.Name != nil || update.Changes.Position != nil || update.Changes.Size != nil || update.Changes.ZIndex != nil || update.Changes.Data == nil {
		return ErrInvalid
	}
	result, err := s.ScriptResult(tx, user, op.RequestID)
	if err != nil {
		return err
	}
	if result.CanvasID != canvasID || result.NodeID != op.NodeID {
		return ErrNotFound
	}
	node, ok := nodes[op.NodeID]
	if !ok {
		return ErrNotFound
	}
	if result.InputBrief != "" {
		_, edges, readErr := readGraph(tx, canvasID)
		if readErr != nil {
			return readErr
		}
		if err = scriptResultInputCurrent(result, node, nodes, edges); err != nil {
			return err
		}
	}
	doc, err := materializeScriptResult(result, node, nodes)
	if err != nil {
		return err
	}
	expected := node.Data
	expected.Script = doc
	// A client prompt plan may mark only this accepted chunk complete in the
	// same transaction as its canonical result. Nothing else in the saved view
	// can change on this path, including task identity and other chunks.
	if !reflect.DeepEqual(expected.ScriptView, update.Changes.Data.ScriptView) {
		view, ok := completedScriptBatchView(node, op.RequestID)
		if !ok {
			return ErrConflict
		}
		expected.ScriptView = view
	}
	if !reflect.DeepEqual(&expected, update.Changes.Data) {
		return ErrConflict
	}
	return nil
}

func completedScriptBatchView(node Node, requestID string) (*ScriptView, bool) {
	view := node.Data.ScriptView
	doc := node.Data.Script
	if view == nil || view.PromptBatch == nil || doc == nil || doc.Draft == nil {
		return nil, false
	}
	draft, plan := doc.Draft, view.PromptBatch
	if draft.RequestID != requestID || draft.Mode == nil || *draft.Mode != "prompts" || draft.ModelID != plan.ModelID || draft.ModelRevision != plan.ModelRevision {
		return nil, false
	}
	for index, chunk := range plan.Chunks {
		if chunk.RequestID != requestID {
			continue
		}
		if (chunk.Status != "submitted" && chunk.Status != "unknown" && chunk.Status != "failed") || !reflect.DeepEqual(chunk.ShotIDs, draft.ShotIDs) {
			return nil, false
		}
		nextView, nextPlan := *view, *plan
		nextPlan.Chunks = append([]ScriptPromptBatchChunk(nil), plan.Chunks...)
		nextPlan.Chunks[index].Status = "applied"
		nextPlan.Chunks[index].Error = ""
		nextView.PromptBatch = &nextPlan
		return &nextView, true
	}
	return nil, false
}

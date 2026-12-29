package canvas

import (
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

// GenerationHistoryNode authorizes the canvas and returns only the saved identity
// and media state needed by the history reader.
func (s *Service) GenerationHistoryNode(tx *gorm.DB, user, canvasID, nodeID string) (string, string, string, error) {
	p, err := s.Context(tx, user, canvasID, scope.Read)
	if err != nil {
		return "", "", "", err
	}
	if !validID(nodeID) {
		return "", "", "", ErrNotFound
	}
	var node struct {
		Type, AssetID string
	}
	err = tx.Table("canvas_nodes n").Select("n.type, n.data->>'assetId' AS asset_id").
		Where("n.canvas_id=? AND n.id=? AND n.type IN ('image','video','audio')", canvasID, nodeID).Take(&node).Error
	return p.ID, node.Type, node.AssetID, lookupError(err)
}

// GenerationHistoryAssets shares the selectable-output rules used by history reads and writes.
// Callers constrain t by canvas, node, scope and kind before executing the query.
func GenerationHistoryAssets(tx *gorm.DB, kind string) *gorm.DB {
	query := tx.Table(kind+"_assets a").
		Joins("JOIN image_tasks t ON t.id=a.task_id AND t.scope_id=a.scope_id").
		Where("t.status='succeeded' AND t.kind=?", kind)
	switch kind {
	case "image":
		return query.Joins("LEFT JOIN image_task_outputs o ON o.task_id=t.id AND o.asset_id=a.id").
			Where(`CASE t.image_operation->>'kind'
				WHEN 'layers' THEN false
				WHEN 'cutout' THEN o.role='foreground'
				ELSE COALESCE(o.role='image', NOT EXISTS (SELECT 1 FROM image_task_outputs WHERE task_id=t.id))
				END`)
	case "audio":
		return query.Joins("LEFT JOIN audio_task_outputs o ON o.task_id=t.id AND o.asset_id=a.id")
	default:
		return query
	}
}

func validateHistorySelection(tx *gorm.DB, row Summary, node Node, data Data) error {
	chosen := data.OutputSelection
	if chosen == nil || chosen.BaseTaskID == "" ||
		(node.Data.OutputSelection != nil && *chosen == *node.Data.OutputSelection) {
		return nil
	}
	if !validID(chosen.TaskID) || !validID(chosen.BaseTaskID) || !validID(chosen.AssetID) ||
		chosen.AssetID != data.AssetID || (node.Type != "image" && node.Type != "video" && node.Type != "audio") ||
		node.Data.LayerComposition != nil || data.LayerComposition != nil {
		return ErrInvalid
	}
	if chosen.BaseTaskID != node.TaskID {
		return ErrConflict
	}
	var ready int64
	if err := tx.Table("image_tasks").
		Where("id=? AND status NOT IN ('queued','submitting','processing','saving')", node.TaskID).
		Count(&ready).Error; err != nil {
		return err
	}
	if ready != 1 {
		return ErrConflict
	}
	var matches int64
	err := GenerationHistoryAssets(tx, node.Type).
		Where(
			"t.id=? AND t.canvas_id=? AND t.node_id=? AND t.scope_id=? AND a.id=?",
			chosen.TaskID,
			row.ID,
			node.ID,
			row.ScopeID,
			chosen.AssetID,
		).
		Count(&matches).Error
	if err == nil && matches != 1 {
		return ErrInvalid
	}
	return err
}

func recordAgentResultSave(tx *gorm.DB, row Summary, node Node, requestID string) error {
	if node.TaskID == "" || node.Data.AssetID == "" || node.Data.OutputSelection != nil {
		return nil
	}
	assets := GenerationHistoryAssets(tx, node.Type).Select("a.id").
		Where(
			"t.id=m.generation_task_id AND t.canvas_id=m.canvas_id AND t.node_id=m.canvas_node_id AND a.id=?",
			node.Data.AssetID,
		)
	return tx.Exec(`INSERT INTO agent_canvas_result_receipts
		(canvas_id,node_id,task_id,asset_id,request_id,revision)
		SELECT m.canvas_id,m.canvas_node_id,m.generation_task_id, ?, ?, ?
		FROM agent_media_requests m
		JOIN agent_runs r ON r.id=m.run_id AND r.finished_at IS NULL
		WHERE m.canvas_id=? AND m.canvas_node_id=? AND m.generation_task_id=? AND m.status='approved'
			AND EXISTS (?)
		ON CONFLICT DO NOTHING`,
		node.Data.AssetID, requestID, row.Revision+1, row.ID, node.ID, node.TaskID, assets).Error
}

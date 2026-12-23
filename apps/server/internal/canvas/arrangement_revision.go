package canvas

import (
	"context"
	"encoding/json"

	"gorm.io/gorm"
)

// PositionOnlyBatch cannot overwrite newer content, dimensions or viewport state.
func PositionOnlyBatch(b Batch) bool {
	if b.Name != nil || b.Viewport != nil || b.ScriptApply != nil || len(b.Nodes.Update) == 0 ||
		len(b.Nodes.Create)+len(b.Nodes.Delete)+len(b.Edges.Create)+len(b.Edges.Update)+len(b.Edges.Delete) != 0 {
		return false
	}
	for _, update := range b.Nodes.Update {
		c := update.Changes
		if c.Position == nil || c.Name != nil || c.Size != nil || c.Data != nil || c.ZIndex != nil {
			return false
		}
	}
	return true
}

func checkBatchRevision(tx *gorm.DB, row Summary, user string, b Batch) error {
	if teamCanvas(row) || row.Revision == b.BaseRevision {
		return nil
	}
	if PositionOnlyBatch(b) {
		return viewportChangesOnly(tx, user, row.ID, b.BaseRevision, row.Revision)
	}
	return ErrConflict
}

// CheckArrangementRevision rechecks authoritative save receipts, never retries a
// rejected write. Missing history or any graph edit retains the normal conflict.
func (s *Service) CheckArrangementRevision(ctx context.Context, user, canvasID string, revision int64) error {
	tx := s.DB.WithContext(ctx)
	row, err := lockCanvas(tx, user, canvasID, false)
	if err != nil {
		return err
	}
	return viewportChangesOnly(tx, user, canvasID, revision, row.Revision)
}

func viewportChangesOnly(tx *gorm.DB, user, canvasID string, from, to int64) error {
	if from == to {
		return nil
	}
	if from < 0 || from > to || to-from > 256 {
		return ErrConflict
	}
	var receipts []saveRow
	err := tx.Select("response").Where("canvas_id = ? AND user_id = ?", canvasID, user).
		Where("(response->'canvas'->>'revision')::bigint > ?", from).
		Where("(response->'canvas'->>'revision')::bigint <= ?", to).
		Order("(response->'canvas'->>'revision')::bigint").Limit(257).Find(&receipts).Error
	if err != nil {
		return err
	}
	if int64(len(receipts)) != to-from {
		return ErrConflict
	}
	for i, receipt := range receipts {
		var result BatchResult
		if err := json.Unmarshal([]byte(receipt.Response), &result); err != nil {
			return err
		}
		if result.Canvas.Revision != from+int64(i)+1 ||
			len(result.Nodes.Created)+len(result.Nodes.Updated)+len(result.Nodes.Deleted)+
				len(result.Edges.Created)+len(result.Edges.Updated)+len(result.Edges.Deleted) != 0 {
			return ErrConflict
		}
	}
	return nil
}

package canvas

import "gorm.io/gorm"

// Only aggregate the five visible rows. The reference index is updated in the same
// transaction as the graph, including removals; no node data is loaded here.
func loadRecentCovers(tx *gorm.DB, scopeID string, rows []Summary) error {
	ids := make([]string, 0, len(rows))
	byID := make(map[string]*Summary, len(rows))
	for i := range rows {
		ids = append(ids, rows[i].ID)
		byID[rows[i].ID] = &rows[i]
	}
	var covers []struct{ CanvasID, AssetID string }
	err := tx.Table("canvas_node_assets AS r").
		Select("DISTINCT ON (r.canvas_id) r.canvas_id, r.asset_id").
		Joins("JOIN image_assets AS a ON a.id=r.asset_id AND a.scope_id=?", scopeID).
		Where("r.canvas_id IN ? AND a.content_type IN ?", ids, []string{"image/jpeg", "image/png", "image/webp"}).
		Order("r.canvas_id, a.created_at DESC, r.asset_id DESC").Scan(&covers).Error
	if err != nil {
		return err
	}
	for _, cover := range covers {
		byID[cover.CanvasID].PreviewImageAssetID = cover.AssetID
	}
	return nil
}

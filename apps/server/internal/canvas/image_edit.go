package canvas

import (
	"encoding/json"
	"errors"
	"gorm.io/gorm"
)

// AuthorizeMediaEdit shares the save/takeover lock. It never writes node data.
func (s *Service) AuthorizeMediaEdit(tx *gorm.DB, user, id, nodeID, assetID, kind string, revision int64, access Access) error {
	row, err := lockCanvas(tx, user, id, true)
	if err != nil {
		return err
	}
	if err = checkAccess(tx, user, id, access); err != nil {
		return err
	}
	if teamCanvas(row) {
		if err = checkNodeLocks(tx, user, id, access, []string{nodeID}); err != nil {
			return err
		}
	}
	if row.Revision != revision {
		return ErrConflict
	}
	var node nodeRow
	if err = tx.First(&node, "canvas_id = ? AND id = ?", id, nodeID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrNotFound
		}
		return err
	}
	var data Data
	if err = json.Unmarshal([]byte(node.Data), &data); err != nil {
		return err
	}
	if (kind != "image" && kind != "video" && kind != "audio") || node.Type != kind || data.AssetID != assetID {
		return ErrConflict
	}
	return nil
}

// AuthorizeImageUpload uses the same lock and editing entitlement as canvas saves.
func (s *Service) AuthorizeImageUpload(tx *gorm.DB, user, id string, revision int64, access Access) error {
	row, err := lockCanvas(tx, user, id, true)
	if err != nil {
		return err
	}
	if err = checkAccess(tx, user, id, access); err != nil {
		return err
	}
	if row.Revision != revision {
		return ErrConflict
	}
	return nil
}

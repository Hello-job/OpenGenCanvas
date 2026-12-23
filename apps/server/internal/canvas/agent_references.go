package canvas

import "gorm.io/gorm"

type AgentImageReference struct{ NodeID, AssetID string }

// Share-lock the same canvas row used by saves before freezing explicit input references.
func (s *Service) ValidateAgentImages(tx *gorm.DB, user, canvasID string, references []AgentImageReference) error {
	if err := s.PersonalContext(tx, user, canvasID); err != nil {
		return err
	}

	if _, err := lockCanvas(tx, user, canvasID, false); err != nil {
		return err
	}
	nodes, _, err := readGraph(tx, canvasID)
	if err != nil {
		return err
	}
	for _, reference := range references {
		node, exists := nodes[reference.NodeID]
		if !exists || node.Type != "image" || node.Data.AssetID != reference.AssetID {
			return ErrConflict
		}
	}
	return nil
}

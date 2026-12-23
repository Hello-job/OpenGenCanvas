package canvas

import (
	"bytes"
	"encoding/json"
	"io"
	"reflect"

	"gorm.io/gorm"
)

// DirectorInputContext uses the same canvas row lock as saving and accepting
// media tasks. The saved pending request is the authoritative creative input.
func (s *Service) DirectorInputContext(tx *gorm.DB, user, canvasID, nodeID string, revision int64, access Access, updatedAt string) (*DirectorDeskNodeDocument, []ScriptMediaReference, error) {
	if err := s.PersonalContext(tx, user, canvasID); err != nil {
		return nil, nil, err
	}

	if err := s.AuthorizeDirectorExport(tx, user, canvasID, nodeID, revision, access, updatedAt); err != nil {
		return nil, nil, err
	}
	nodes, edges, err := readGraph(tx, canvasID)
	if err != nil {
		return nil, nil, err
	}
	node := nodes[nodeID]
	doc := node.Data.Director
	if !DirectorDocumentOK(doc) || doc.Generation == nil || doc.Generation.Status != "pending" || doc.Generation.DocumentUpdatedAt != updatedAt || (doc.Generation.ConversationID == "" && node.Data.Prompt != doc.Generation.Prompt) {
		return nil, nil, ErrInvalid
	}
	media, err := directorInputs(tx, user, nodeID, nodes, edges)
	return doc, media, err
}

func directorInputs(tx *gorm.DB, user, nodeID string, nodes map[string]Node, edges map[string]Edge) ([]ScriptMediaReference, error) {
	refs := []ScriptMediaReference{}
	for _, edge := range edges {
		if edge.Target != nodeID {
			continue
		}
		source, ok := nodes[edge.Source]
		if !ok || source.Type != "image" || source.Data.AssetID == "" || source.Data.LayerComposition != nil {
			return nil, ErrInvalid
		}
		var count int64
		if err := tx.Table("image_assets").Where("id=? AND user_id=?", source.Data.AssetID, user).Count(&count).Error; err != nil {
			return nil, err
		}
		if count != 1 {
			return nil, ErrNotFound
		}
		refs = append(refs, ScriptMediaReference{NodeID: source.ID, Kind: "image", AssetID: source.Data.AssetID, Name: source.Name})
	}
	if len(refs) > 1 {
		return nil, ErrInvalid
	}
	return refs, nil
}

// DirectorResultCurrent never writes the scene. A later input, edited scene,
// removed/replaced reference or deleted node cannot be replaced by an old run.
func (s *Service) DirectorResultCurrent(tx *gorm.DB, user, canvasID, nodeID string, base *DirectorDeskNodeDocument, media []ScriptMediaReference) error {
	if err := s.PersonalContext(tx, user, canvasID); err != nil {
		return err
	}

	if _, err := lockCanvas(tx, user, canvasID, false); err != nil {
		return err
	}
	nodes, edges, err := readGraph(tx, canvasID)
	if err != nil {
		return err
	}
	node, ok := nodes[nodeID]
	if !ok {
		return ErrNotFound
	}
	if base == nil || node.Type != "director" || !reflect.DeepEqual(node.Data.Director, base) || base.Generation == nil || (base.Generation.ConversationID == "" && node.Data.Prompt != base.Generation.Prompt) {
		return ErrConflict
	}
	current, err := directorInputs(tx, user, nodeID, nodes, edges)
	if err != nil {
		return err
	}
	if !reflect.DeepEqual(current, media) {
		return ErrConflict
	}
	return nil
}

// DecodeDirectorProject rejects unknown properties (including executable code,
// URLs and undeclared asset references) before the normal document validation.
func DecodeDirectorProject(encoded []byte) (DirectorDeskProject, error) {
	var project DirectorDeskProject
	decoder := json.NewDecoder(bytes.NewReader(encoded))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&project); err != nil {
		return project, ErrInvalid
	}
	if decoder.Decode(new(any)) != io.EOF {
		return project, ErrInvalid
	}
	return project, nil
}

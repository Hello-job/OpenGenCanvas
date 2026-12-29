package canvas

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/studio"
)

func distinct(groups ...[]string) bool {
	seen := map[string]bool{}
	for _, ids := range groups {
		for _, id := range ids {
			if !validID(id) || seen[id] {
				return false
			}
			seen[id] = true
		}
	}
	return true
}
func batchOK(b Batch) bool {
	nc, nu, ec, eu := []string{}, []string{}, []string{}, []string{}
	for _, n := range b.Nodes.Create {
		nc = append(nc, n.ID)
	}
	for _, n := range b.Nodes.Update {
		nu = append(nu, n.ID)
	}
	for _, e := range b.Edges.Create {
		ec = append(ec, e.ID)
	}
	for _, e := range b.Edges.Update {
		eu = append(eu, e.ID)
	}
	count := len(nc) + len(nu) + len(ec) + len(eu) + len(b.Nodes.Delete) + len(b.Edges.Delete)
	return validID(b.RequestID) && b.BaseRevision >= 0 && count <= 2000 && distinct(nc, nu, b.Nodes.Delete) && distinct(ec, eu, b.Edges.Delete) && (b.Name == nil || nameOK(*b.Name)) && (b.Viewport == nil || viewportOK(*b.Viewport))
}
func nodeAssetIDs(n Node) []string {
	ids := []string{}
	seen := map[string]bool{}
	add := func(id string) {
		if id != "" && !seen[id] {
			ids = append(ids, id)
			seen[id] = true
		}
	}
	add(n.Data.AssetID)
	if d := n.Data.Script; d != nil {
		for _, asset := range d.Assets {
			add(asset.AssetID)
		}
		for _, shot := range d.Shots {
			for _, binding := range shot.CharacterImages {
				if binding != nil {
					add(binding.AssetID)
				}
			}
			if shot.ReferenceFrame != nil {
				add(shot.ReferenceFrame.AssetID)
			}
		}
		if v := n.Data.ScriptView; v != nil {
			for _, version := range v.MediaVersions {
				if version.Kind == "image" {
					add(version.AssetID)
				}
			}
		}
	}
	addDirectorSourceAssets(n.Data.Director, add)
	for _, id := range editorSourceAssets(n) {
		add(id)
	}
	if doc := n.Data.LayerComposition; doc != nil {
		for _, l := range doc.Layers {
			add(l.AssetID)
		}
	}
	if n.Data.ImageOperation != nil {
		add(n.Data.ImageOperation.SourceAssetID)
	}
	if n.Data.Repaint != nil {
		add(n.Data.Repaint.SourceAssetID)
		add(n.Data.Repaint.InputAssetID)
	}
	return ids
}

func editorSourceAssets(n Node) []string {
	var ids []string
	if d := n.Data.ImageEditor; d != nil {
		ids = d.assetIDs()
	}
	if a := n.Data.ImageAnalysis; a != nil {
		ids = append(ids, a.SourceAssetID)
	}
	return ids
}

// Script history can retain both image and video media in the existing per-kind indexes.
func nodeAssetsByKind(n Node, kind string) []string {
	if n.Type == "script" {
		if kind == "image" {
			return nodeAssetIDs(n)
		}
		ids := []string{}
		seen := map[string]bool{}
		if v := n.Data.ScriptView; v != nil {
			for _, version := range v.MediaVersions {
				if version.Kind == kind && !seen[version.AssetID] {
					ids = append(ids, version.AssetID)
					seen[version.AssetID] = true
				}
			}
		}
		return ids
	}
	actual := "image"
	if n.Type == "video" || n.Type == "audio" {
		actual = n.Type
	}
	if actual == kind {
		return nodeAssetIDs(n)
	}
	return nil
}
func assetTables(n Node) (string, string) {
	if n.Type == "audio" {
		return "audio_assets", "canvas_node_audio_assets"
	}
	if n.Type == "video" {
		return "video_assets", "canvas_node_video_assets"
	}
	return "image_assets", "canvas_node_assets"
}
func validateRefs(tx *gorm.DB, user string, n Node, scopeIDs ...string) error {
	scopeID := scope.PersonalID(user)
	if len(scopeIDs) > 0 {
		scopeID = scopeIDs[0]
	}
	if scopeID != scope.PersonalID(user) && (n.Type == "script" || n.Type == "director") {
		return scope.ErrFeatureUnavailable
	}
	for _, object := range directorModels(n) {
		if _, err := studio.DirectorModelInput(tx, user, object.ModelAssetID, object.ModelProjectID); err != nil {
			return ErrInvalid
		}
	}
	if err := validateVoiceRefs(tx, user, scopeID, n); err != nil {
		return err
	}
	if doc := n.Data.LayerComposition; doc != nil {
		if err := validateLayerRefs(tx, scopeID, doc); err != nil {
			return err
		}
	}
	return validateMediaRefs(tx, scopeID, n)
}

func validateVoiceRefs(tx *gorm.DB, user, scopeID string, n Node) error {
	if n.Data.Audio == nil {
		return nil
	}
	ids := []string{n.Data.Audio.VoiceID}
	for _, d := range n.Data.Audio.Drafts {
		ids = append(ids, d.VoiceID)
	}
	for _, id := range ids {
		if id == "" {
			continue
		}
		var count int64
		if e := tx.Table("audio_voices").Where(
			"id=? AND (user_id IS NULL OR (user_id=? AND ?=?))",
			id, user, scopeID, scope.PersonalID(user),
		).Count(&count).Error; e != nil {
			return e
		}
		if count != 1 {
			return ErrInvalid
		}
	}
	return nil
}

func validateMediaRefs(tx *gorm.DB, scopeID string, n Node) error {
	if selected := n.Data.OutputSelection; selected != nil && selected.BaseTaskID == "" {
		var count int64
		table, kind := "image_task_outputs AS o", "image"
		if n.Type == "audio" {
			table, kind = "audio_task_outputs AS o", "audio"
		}
		query := tx.Table(table).Where("t.kind=?", kind)
		if n.Type == "image" {
			query = query.Where("(t.image_operation->>'kind' IS DISTINCT FROM 'cutout' OR o.role='foreground')")
		}
		if err := query.Joins("JOIN image_tasks t ON t.id=o.task_id").Where(
			"o.task_id=? AND o.asset_id=? AND t.scope_id=? AND t.status='succeeded'",
			selected.TaskID, selected.AssetID, scopeID,
		).Count(&count).Error; err != nil {
			return err
		}
		if count != 1 {
			return ErrInvalid
		}
	}
	for _, kind := range []string{"image", "video", "audio"} {
		for _, assetID := range nodeAssetsByKind(n, kind) {
			var count int64
			if e := tx.Table(kind+"_assets").Where("id = ? AND scope_id = ?", assetID, scopeID).Count(&count).Error; e != nil {
				return e
			}
			if count != 1 {
				return ErrInvalid
			}
		}
	}
	if n.TaskID != "" {
		var count int64
		if e := tx.Table("image_tasks").Where("id = ? AND scope_id = ? AND kind = ?", n.TaskID, scopeID, n.Type).Count(&count).Error; e != nil {
			return e
		}
		if count != 1 {
			return ErrInvalid
		}
	}
	return nil
}
func nodeRecord(canvasID string, n Node) nodeRow {
	raw, _ := json.Marshal(n.Data)
	r := nodeRow{CanvasID: canvasID, ID: n.ID, Type: n.Type, SchemaVersion: n.SchemaVersion, Name: n.Name, PositionX: n.Position.X, PositionY: n.Position.Y, Width: n.Size.Width, Height: n.Size.Height, ZIndex: n.ZIndex, Data: string(raw)}
	if n.TaskID != "" {
		r.LastTaskID = &n.TaskID
	}
	return r
}
func edgeRecord(canvasID string, e Edge) edgeRow {
	return edgeRow{CanvasID: canvasID, ID: e.ID, SourceNodeID: e.Source, TargetNodeID: e.Target, SourcePortID: e.SourcePort, TargetPortID: e.TargetPort, InputOrder: e.Order}
}
func syncAssetRefs(tx *gorm.DB, canvasID string, n Node) error {
	for _, table := range []string{"canvas_node_assets", "canvas_node_video_assets", "canvas_node_audio_assets", "canvas_node_model_assets"} {
		if e := tx.Table(table).Where("canvas_id = ? AND node_id = ?", canvasID, n.ID).Delete(nil).Error; e != nil {
			return e
		}
	}
	seenModels := map[string]bool{}
	for _, object := range directorModels(n) {
		if seenModels[object.ModelAssetID] {
			continue
		}
		seenModels[object.ModelAssetID] = true
		if err := tx.Table("canvas_node_model_assets").Create(map[string]any{"canvas_id": canvasID, "node_id": n.ID, "asset_id": object.ModelAssetID}).Error; err != nil {
			return err
		}
	}
	for _, kind := range []string{"image", "video", "audio"} {
		refs := "canvas_node_" + kind + "_assets"
		if kind == "image" {
			refs = "canvas_node_assets"
		}
		for _, assetID := range nodeAssetsByKind(n, kind) {
			if e := tx.Table(refs).Create(map[string]any{"canvas_id": canvasID, "node_id": n.ID, "asset_id": assetID}).Error; e != nil {
				return e
			}
		}
	}
	return nil
}
func (s *Service) Save(ctx context.Context, user, id string, b Batch) (BatchResult, error) {
	result := BatchResult{
		Nodes: NodeResult{Created: []Node{}, Updated: []Node{}, Deleted: []string{}},
		Edges: EdgeResult{Created: []Edge{}, Updated: []Edge{}, Deleted: []string{}},
	}
	if !batchOK(b) {
		return result, ErrInvalid
	}
	raw, e := json.Marshal(b)
	if e != nil || len(raw) > 4*1024*1024 {
		return result, ErrInvalid
	}
	sum := sha256.Sum256(raw)
	hash := hex.EncodeToString(sum[:])
	e = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, e := lockCanvas(tx, user, id, true)
		if e != nil {
			return e
		}
		var saved saveRow
		e = tx.First(&saved, "canvas_id = ? AND request_id = ?", id, b.RequestID).Error
		if e == nil {
			if saved.UserID != user || saved.RequestHash != hash {
				return ErrConflict
			}
			return json.Unmarshal([]byte(saved.Response), &result)
		}
		if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
		if e = checkAccess(tx, user, id, b.Access); e != nil {
			return e
		}
		if e = checkBatchRevision(tx, row, user, b); e != nil {
			return e
		}
		setting, e := platform.Read(tx)
		if e != nil {
			return e
		}
		if e = platform.Rate(tx, user, "canvas-save", setting.Policy.Request.CanvasSavePerMinute); e != nil {
			return e
		}
		if err := s.applyCanvasBatch(tx, user, id, row, b, &result); err != nil {
			return err
		}
		response, e := json.Marshal(result)
		if e != nil {
			return e
		}
		return tx.Create(&saveRow{
			UserID: user, CanvasID: id, RequestID: b.RequestID, RequestHash: hash,
			ContentHash: BatchContentHash(b), Response: string(response),
		}).Error
	})
	return result, e
}

func (s *Service) applyCanvasBatch(tx *gorm.DB, user, id string, row Summary, b Batch, result *BatchResult) error {
	nodes, edges, e := readGraph(tx, id)
	if e != nil {
		return e
	}
	var touchedNodes []string
	if teamCanvas(row) {
		touchedNodes, _ = teamWriteSet(b, nodes, edges)
		if e = validateTeamWrite(tx, user, row, b, nodes, edges); e != nil {
			return e
		}
	}
	if e = s.validateScriptApply(tx, user, id, b, nodes); e != nil {
		return e
	}
	changes := batchChanges{nodes: nodes, edges: edges}
	if err := changes.applyNodes(tx, row, b.Nodes); err != nil {
		return err
	}
	if err := changes.applyEdges(b.Edges); err != nil {
		return err
	}
	if err := changes.validate(tx, user, row.ScopeID, b); err != nil {
		return err
	}
	if err := changes.writeNodes(tx, id, row, b, result); err != nil {
		return err
	}
	if err := changes.writeEdges(tx, id, b.Edges, result); err != nil {
		return err
	}
	if b.Name != nil {
		row.Name = *b.Name
	}
	if b.Viewport != nil {
		row.ViewportX = b.Viewport.X
		row.ViewportY = b.Viewport.Y
		row.ViewportZoom = b.Viewport.Zoom
	}
	row.Revision++
	if e = tx.Save(&row).Error; e != nil {
		return e
	}
	result.Canvas = row
	result.Viewport = viewport(row)
	if teamCanvas(row) {
		result.includeTouchedNodes(nodes, touchedNodes)
	}
	if e = versionResult(tx, row, user, b.Access, result); e != nil {
		return e
	}
	result.Nodes.Created, e = NodeViews(tx, user, result.Nodes.Created, row.ScopeID)
	if e != nil {
		return e
	}
	result.Nodes.Updated, e = NodeViews(tx, user, result.Nodes.Updated, row.ScopeID)
	if e != nil {
		return e
	}
	return nil
}

func (result *BatchResult) includeTouchedNodes(nodes map[string]Node, touchedNodes []string) {
	seen := map[string]bool{}
	for _, n := range result.Nodes.Created {
		seen[n.ID] = true
	}
	for _, n := range result.Nodes.Updated {
		seen[n.ID] = true
	}
	for _, nodeID := range touchedNodes {
		if n, ok := nodes[nodeID]; ok && !seen[nodeID] {
			result.Nodes.Updated = append(result.Nodes.Updated, n)
			seen[nodeID] = true
		}
	}
}

// Build the proposed graph in memory before writing any of its rows.
type batchChanges struct {
	nodes                                    map[string]Node
	edges                                    map[string]Edge
	removedNodes, removedEdges, resultWrites map[string]bool
}

func (g *batchChanges) applyNodes(tx *gorm.DB, row Summary, b NodeBatch) error {
	nodes := g.nodes
	for _, n := range b.Create {
		if _, ok := nodes[n.ID]; ok {
			return ErrInvalid
		}
		if err := validateHistorySelection(
			tx,
			row,
			Node{ID: n.ID, Type: n.Type, TaskID: n.TaskID},
			n.Data,
		); err != nil {
			return err
		}
		nodes[n.ID] = n
	}
	g.resultWrites = map[string]bool{}
	for _, u := range b.Update {
		if err := g.updateNode(tx, row, u); err != nil {
			return err
		}
	}
	g.removedNodes = map[string]bool{}
	for _, nodeID := range b.Delete {
		if _, ok := nodes[nodeID]; !ok {
			return ErrInvalid
		}
		delete(nodes, nodeID)
		g.removedNodes[nodeID] = true
	}
	return nil
}

func (g *batchChanges) updateNode(tx *gorm.DB, row Summary, u NodeUpdate) error {
	n, ok := g.nodes[u.ID]
	if !ok {
		return ErrInvalid
	}
	c := u.Changes
	if c.ExpectedTaskID != nil && *c.ExpectedTaskID != n.TaskID {
		return ErrConflict
	}
	if c.Name != nil {
		n.Name = *c.Name
	}
	if c.Position != nil {
		n.Position = *c.Position
	}
	if c.Size != nil {
		n.Size = *c.Size
	}
	if c.ZIndex != nil {
		n.ZIndex = *c.ZIndex
	}
	if c.Data != nil {
		if err := validateHistorySelection(tx, row, n, *c.Data); err != nil {
			return err
		}
		if c.Data.AssetID != "" && c.Data.AssetID != n.Data.AssetID {
			g.resultWrites[n.ID] = true
		}
		n.Data = *c.Data
	}
	g.nodes[n.ID] = n
	return nil
}

func (g *batchChanges) applyEdges(b EdgeBatch) error {
	edges := g.edges
	g.removedEdges = map[string]bool{}
	for edgeID, edge := range edges {
		if g.removedNodes[edge.Source] || g.removedNodes[edge.Target] {
			g.removedEdges[edgeID] = true
			delete(edges, edgeID)
		}
	}
	for _, edgeID := range b.Delete {
		if _, ok := edges[edgeID]; !ok && !g.removedEdges[edgeID] {
			return ErrInvalid
		}
		g.removedEdges[edgeID] = true
		delete(edges, edgeID)
	}
	for _, edge := range b.Create {
		if _, ok := edges[edge.ID]; ok {
			return ErrInvalid
		}
		edges[edge.ID] = edge
	}
	for _, u := range b.Update {
		if _, ok := edges[u.ID]; !ok {
			return ErrInvalid
		}
		if u.Changes.ID != "" && u.Changes.ID != u.ID {
			return ErrInvalid
		}
		u.Changes.ID = u.ID
		edges[u.ID] = u.Changes
	}
	return nil
}

func (g *batchChanges) validate(tx *gorm.DB, user, scopeID string, b Batch) error {
	if !validateGraph(g.nodes, g.edges) {
		return ErrInvalid
	}
	total := 0
	for _, n := range g.nodes {
		r, _ := json.Marshal(n)
		total += len(r)
	}
	if total > 8*1024*1024 {
		return ErrInvalid
	}
	for _, n := range b.Nodes.Create {
		if e := validateRefs(tx, user, n, scopeID); e != nil {
			return e
		}
	}
	for _, u := range b.Nodes.Update {
		if e := validateRefs(tx, user, g.nodes[u.ID], scopeID); e != nil {
			return e
		}
	}
	return nil
}

func (g *batchChanges) writeNodes(tx *gorm.DB, id string, row Summary, b Batch, result *BatchResult) error {
	if len(g.removedEdges) > 0 {
		ids := []string{}
		for edgeID := range g.removedEdges {
			ids = append(ids, edgeID)
			result.Edges.Deleted = append(result.Edges.Deleted, edgeID)
		}
		if e := tx.Where("canvas_id = ? AND id IN ?", id, ids).Delete(&edgeRow{}).Error; e != nil {
			return e
		}
	}
	if len(b.Nodes.Delete) > 0 {
		if e := tx.Where("canvas_id = ? AND id IN ?", id, b.Nodes.Delete).Delete(&nodeRow{}).Error; e != nil {
			return e
		}
		result.Nodes.Deleted = b.Nodes.Delete
	}
	for _, n := range b.Nodes.Create {
		record := nodeRecord(id, n)
		if e := tx.Create(&record).Error; e != nil {
			return e
		}
		if e := syncAssetRefs(tx, id, n); e != nil {
			return e
		}
		result.Nodes.Created = append(result.Nodes.Created, n)
	}
	for _, u := range b.Nodes.Update {
		n := g.nodes[u.ID]
		r := nodeRecord(id, n)
		if e := tx.Model(&nodeRow{}).Where("canvas_id = ? AND id = ?", id, n.ID).Updates(map[string]any{
			"name": r.Name, "position_x": r.PositionX, "position_y": r.PositionY,
			"width": r.Width, "height": r.Height, "z_index": r.ZIndex, "data": r.Data,
		}).Error; e != nil {
			return e
		}
		if e := syncAssetRefs(tx, id, n); e != nil {
			return e
		}
		if g.resultWrites[n.ID] {
			if e := recordAgentResultSave(tx, row, n, b.RequestID); e != nil {
				return e
			}
		}
		result.Nodes.Updated = append(result.Nodes.Updated, n)
	}
	return nil
}

func (g *batchChanges) writeEdges(tx *gorm.DB, id string, b EdgeBatch, result *BatchResult) error {
	for _, edge := range b.Create {
		record := edgeRecord(id, edge)
		if e := tx.Create(&record).Error; e != nil {
			return e
		}
		result.Edges.Created = append(result.Edges.Created, edge)
	}
	for _, u := range b.Update {
		edge := g.edges[u.ID]
		record := edgeRecord(id, edge)
		if e := tx.Model(&edgeRow{}).Where("canvas_id = ? AND id = ?", id, edge.ID).Updates(map[string]any{
			"source_node_id": record.SourceNodeID, "target_node_id": record.TargetNodeID,
			"source_port_id": record.SourcePortID, "target_port_id": record.TargetPortID,
			"input_order": record.InputOrder,
		}).Error; e != nil {
			return e
		}
		result.Edges.Updated = append(result.Edges.Updated, edge)
	}
	return nil
}

// BatchContentHash excludes the page lease, allowing an Agent receipt to verify the
// exact immutable edit after refresh without treating a copied page identity as authority.
func BatchContentHash(b Batch) string {
	b.Access = Access{}
	data, _ := json.Marshal(b)
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
func (s *Service) VerifyAgentReceipt(ctx context.Context, user, canvasID string, batch Batch) (BatchResult, error) {
	var out BatchResult
	if _, e := lockCanvas(s.DB.WithContext(ctx), user, canvasID, false); e != nil {
		return out, e
	}
	var receipt saveRow
	if e := s.DB.WithContext(ctx).First(&receipt, "canvas_id = ? AND request_id = ? AND user_id=?", canvasID, batch.RequestID, user).Error; e != nil {
		return out, lookupError(e)
	}
	if receipt.ContentHash != BatchContentHash(batch) {
		return out, ErrConflict
	}
	if e := json.Unmarshal([]byte(receipt.Response), &out); e != nil {
		return out, e
	}
	return out, nil
}

func addDirectorSourceAssets(d *DirectorDeskNodeDocument, add func(string)) {
	if d != nil {
		add(d.Project.Scene.PanoramaAssetID)
		if d.Preview != nil {
			add(d.Preview.AssetID)
		}
		for _, shot := range d.Project.CameraShots {
			add(shot.AssetID)
		}
	}
}

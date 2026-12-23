package canvas

import (
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"reflect"
)

func teamWriteSet(b Batch, nodes map[string]Node, edges map[string]Edge) ([]string, []string) {
	ns, es := map[string]bool{}, map[string]bool{}
	members := func(n Node) []string {
		ids := []string{}
		if n.Data.Group != nil {
			ids = append(ids, n.Data.Group.Members...)
		}
		if n.Data.Storyboard != nil {
			for _, id := range n.Data.Storyboard.Slots {
				if id != nil {
					ids = append(ids, *id)
				}
			}
		}
		return ids
	}
	addMembers := func(ids []string) {
		for _, id := range ids {
			if _, ok := nodes[id]; ok {
				ns[id] = true
			}
		}
	}
	for _, n := range b.Nodes.Create {
		addMembers(members(n))
	}
	for _, u := range b.Nodes.Update {
		ns[u.ID] = true
		if u.Changes.Data != nil {
			old := nodes[u.ID]
			next := old
			next.Data = *u.Changes.Data
			if !reflect.DeepEqual(members(old), members(next)) {
				addMembers(members(old))
				addMembers(members(next))
			}
		}
	}
	for _, id := range b.Nodes.Delete {
		ns[id] = true
		addMembers(members(nodes[id]))
	}
	removed := map[string]bool{}
	for _, id := range b.Nodes.Delete {
		removed[id] = true
	}
	add := func(e Edge) {
		if _, ok := nodes[e.Source]; ok {
			ns[e.Source] = true
		}
		if _, ok := nodes[e.Target]; ok {
			ns[e.Target] = true
		}
	}
	for _, e := range b.Edges.Create {
		add(e)
	}
	for _, u := range b.Edges.Update {
		es[u.ID] = true
		add(edges[u.ID])
		add(u.Changes)
	}
	for _, id := range b.Edges.Delete {
		es[id] = true
		add(edges[id])
	}
	for id, e := range edges {
		if removed[e.Source] || removed[e.Target] {
			es[id] = true
			add(e)
		}
	}
	nids, eids := []string{}, []string{}
	for id := range ns {
		nids = append(nids, id)
	}
	for id := range es {
		eids = append(eids, id)
	}
	return nids, eids
}
func validateTeamWrite(tx *gorm.DB, user string, row Summary, b Batch, nodes map[string]Node, edges map[string]Edge) error {
	c := b.Collaboration
	if c == nil || c.Protocol != 1 {
		return ErrReadOnly
	}
	if b.BaseRevision > row.Revision || b.Name != nil && b.BaseRevision != row.Revision {
		return ErrConflict
	}
	if b.Viewport != nil {
		return ErrInvalid
	}
	ns, es := teamWriteSet(b, nodes, edges)
	for _, id := range ns {
		n, ok := nodes[id]
		if !ok || n.Version < 1 || c.Nodes[id] != n.Version {
			return ErrConflict
		}
	}
	for _, id := range es {
		n, ok := edges[id]
		if !ok || n.Version < 1 || c.Edges[id] != n.Version {
			return ErrConflict
		}
	}
	for _, n := range b.Nodes.Create {
		var prior entityVersion
		e := tx.First(&prior, "canvas_id=? AND kind='node' AND entity_id=?", row.ID, n.ID).Error
		if e == nil {
			if !prior.Deleted || b.BaseRevision != row.Revision {
				return ErrConflict
			}
			if e = checkNodeLocks(tx, user, row.ID, b.Access, []string{n.ID}); e != nil {
				return e
			}
		} else if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
	}
	for _, n := range b.Edges.Create {
		var prior entityVersion
		e := tx.First(&prior, "canvas_id=? AND kind='edge' AND entity_id=?", row.ID, n.ID).Error
		if e == nil {
			if !prior.Deleted || b.BaseRevision != row.Revision {
				return ErrConflict
			}
		} else if !errors.Is(e, gorm.ErrRecordNotFound) {
			return e
		}
	}
	return checkNodeLocks(tx, user, row.ID, b.Access, ns)
}
func bumpEntity(tx *gorm.DB, canvasID, kind, id string, deleted bool) (int64, error) {
	var v entityVersion
	e := tx.First(&v, "canvas_id=? AND kind=? AND entity_id=?", canvasID, kind, id).Error
	if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
		return 0, e
	}
	v.CanvasID, v.Kind, v.EntityID, v.Deleted = canvasID, kind, id, deleted
	v.Version++
	return v.Version, tx.Save(&v).Error
}
func versionResult(tx *gorm.DB, row Summary, user string, access Access, result *BatchResult) error {
	for _, kind := range []string{"node", "edge"} {
		if kind == "node" {
			for _, list := range [][]Node{result.Nodes.Created, result.Nodes.Updated} {
				for i := range list {
					version, e := bumpEntity(tx, row.ID, kind, list[i].ID, false)
					if e != nil {
						return e
					}
					list[i].Version = version
				}
			}
			for _, id := range result.Nodes.Deleted {
				if _, e := bumpEntity(tx, row.ID, kind, id, true); e != nil {
					return e
				}
				if teamCanvas(row) {
					if e := tx.Model(&NodeLock{}).Where("canvas_id=? AND node_id=?", row.ID, id).Updates(map[string]any{"session_id": nil, "generation": gorm.Expr("generation+1"), "expires_at": gorm.Expr("clock_timestamp()")}).Error; e != nil {
						return e
					}
				}
			}
		} else {
			for _, list := range [][]Edge{result.Edges.Created, result.Edges.Updated} {
				for i := range list {
					version, e := bumpEntity(tx, row.ID, kind, list[i].ID, false)
					if e != nil {
						return e
					}
					list[i].Version = version
				}
			}
			for _, id := range result.Edges.Deleted {
				if _, e := bumpEntity(tx, row.ID, kind, id, true); e != nil {
					return e
				}
			}
		}
	}
	if !teamCanvas(row) {
		return nil
	}
	current, e := now(tx)
	if e != nil {
		return e
	}
	for _, n := range result.Nodes.Created {
		lock := NodeLock{CanvasID: row.ID, NodeID: n.ID, UserID: user, SessionID: &access.SessionID, SessionGeneration: access.Generation, Generation: 1, ExpiresAt: current.Add(LeaseTTL)}
		if e = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&lock).Error; e != nil {
			return e
		}
	}
	return recordCanvasEvent(tx, *result)
}
func recordCanvasEvent(tx *gorm.DB, result BatchResult) error {
	// Result is an immutable event projection, never another writable document.
	raw, e := json.Marshal(result)
	if e != nil {
		return e
	}
	if e = tx.Table("canvas_change_events").Create(map[string]any{"canvas_id": result.Canvas.ID, "revision": result.Canvas.Revision, "payload": string(raw)}).Error; e != nil {
		return e
	}
	if e = tx.Table("canvas_change_events").Where("canvas_id=? AND revision<=?", result.Canvas.ID, result.Canvas.Revision-100).Delete(nil).Error; e != nil {
		return e
	}
	return invalidateCanvas(tx, result.Canvas.ID)
}

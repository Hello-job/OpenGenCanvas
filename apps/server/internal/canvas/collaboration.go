package canvas

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

// WriteContext is a fenced proof, never a grant of permission. Every mutation
// re-resolves current membership and locks the authoritative canvas row.
type WriteContext struct {
	Protocol int              `json:"protocol"`
	Nodes    map[string]int64 `json:"nodes"`
	Edges    map[string]int64 `json:"edges"`
	Locks    map[string]int64 `json:"locks"`
}
type collaborationSession struct {
	CanvasID          string `gorm:"primaryKey"`
	SessionID         string `gorm:"primaryKey"`
	UserID            string
	MembershipVersion int64
	Generation        int64
	ExpiresAt         time.Time
}

func (collaborationSession) TableName() string { return "canvas_collaboration_sessions" }

type NodeLock struct {
	CanvasID          string    `json:"-" gorm:"primaryKey"`
	NodeID            string    `json:"nodeId" gorm:"primaryKey"`
	SessionID         *string   `json:"sessionId"`
	UserID            string    `json:"userId"`
	Name              string    `json:"name" gorm:"->"`
	SessionGeneration int64     `json:"-"`
	Generation        int64     `json:"generation"`
	ExpiresAt         time.Time `json:"expiresAt"`
}

func (NodeLock) TableName() string { return "canvas_node_locks" }

type Collaborator struct {
	SessionID string `json:"sessionId"`
	UserID    string `json:"userId"`
	Name      string `json:"name"`
}
type CollaborationSync struct {
	Revision int64          `json:"revision"`
	CanEdit  bool           `json:"canEdit"`
	Locks    []NodeLock     `json:"locks"`
	Peers    []Collaborator `json:"peers"`
	Events   []BatchResult  `json:"events"`
	Snapshot *Document      `json:"snapshot,omitempty"`
}
type LockInput struct {
	Access
	NodeIDs []string `json:"nodeIds"`
	Release bool     `json:"release"`
	Restore bool     `json:"restore"`
}
type SyncInput struct {
	Access
	After int64 `json:"after"`
}
type entityVersion struct {
	CanvasID string `gorm:"primaryKey"`
	Kind     string `gorm:"primaryKey"`
	EntityID string `gorm:"primaryKey"`
	Version  int64
	Deleted  bool
}

func (entityVersion) TableName() string { return "canvas_entity_versions" }
func teamCanvas(row Summary) bool       { return strings.HasPrefix(row.ScopeID, "team:") }
func claimSession(tx *gorm.DB, p scope.Principal, id string, in LeaseInput) (Lease, error) {
	current, e := now(tx)
	if e != nil {
		return Lease{}, e
	}
	var previous collaborationSession
	e = tx.First(&previous, "canvas_id=? AND session_id=?", id, in.SessionID).Error
	if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
		return Lease{}, e
	}
	if e == nil && previous.UserID != p.ActorID {
		return Lease{}, ErrReadOnly
	}
	same := e == nil && previous.MembershipVersion == p.MembershipVersion && previous.ExpiresAt.After(current)
	if same && in.Generation != previous.Generation {
		return Lease{}, ErrReadOnly
	}
	if !same {
		previous.Generation++
	}
	previous.CanvasID, previous.SessionID, previous.UserID, previous.MembershipVersion, previous.ExpiresAt = id, in.SessionID, p.ActorID, p.MembershipVersion, current.Add(LeaseTTL)
	if e = tx.Save(&previous).Error; e != nil {
		return Lease{}, e
	}
	lease := Lease{
		CanEdit:    p.Permissions.Write,
		Editable:   p.Permissions.Write,
		Generation: previous.Generation,
		ExpiresAt:  previous.ExpiresAt,
	}
	if p.Kind != "team" {
		// Older clients can explicitly revoke other sessions. Opening a tab or
		// renewing a session must never affect a different page.
		if in.Takeover && p.Permissions.Write {
			e = tx.Model(&collaborationSession{}).
				Where("canvas_id=? AND user_id=? AND session_id<>? AND expires_at>?",
					id, p.ActorID, in.SessionID, current).
				Update("expires_at", current).Error
		}
		return lease, e
	}
	lease.Collaboration = true
	// Only still-live locks may be renewed. An expired fence must be reacquired.
	if e = tx.Model(&NodeLock{}).Where("canvas_id=? AND session_id=? AND user_id=? AND session_generation=? AND expires_at>?", id, in.SessionID, p.ActorID, previous.Generation, current).Update("expires_at", previous.ExpiresAt).Error; e != nil {
		return Lease{}, e
	}
	return lease, nil
}
func checkSession(tx *gorm.DB, p scope.Principal, id string, access Access) error {
	var n int64
	if !validID(access.SessionID) || access.Generation < 1 {
		return ErrReadOnly
	}
	if e := tx.Model(&collaborationSession{}).Where("canvas_id=? AND session_id=? AND user_id=? AND membership_version=? AND generation=? AND expires_at>clock_timestamp()", id, access.SessionID, p.ActorID, p.MembershipVersion, access.Generation).Count(&n).Error; e != nil {
		return e
	}
	if n != 1 {
		return ErrReadOnly
	}
	return nil
}
func liveLockQuery(tx *gorm.DB, id string) *gorm.DB {
	return tx.Table("canvas_node_locks l").Joins("JOIN canvas_collaboration_sessions s ON s.canvas_id=l.canvas_id AND s.session_id=l.session_id AND s.user_id=l.user_id AND s.generation=l.session_generation").Joins("JOIN canvases c ON c.id=l.canvas_id").Joins("JOIN users u ON u.id=s.user_id AND NOT u.disabled").Joins("JOIN team_members m ON m.team_id=substring(c.scope_id from 6)::uuid AND m.user_id=s.user_id AND m.active AND m.version=s.membership_version AND m.role IN ('admin','editor')").Where("l.canvas_id=? AND l.expires_at>clock_timestamp() AND s.expires_at>clock_timestamp()", id)
}
func checkNodeLocks(tx *gorm.DB, user, id string, access Access, ids []string) error {
	if access.Collaboration == nil || access.Collaboration.Protocol != 1 {
		return ErrReadOnly
	}
	if len(ids) == 0 {
		return nil
	}
	var rows []NodeLock
	if e := liveLockQuery(tx, id).Select("l.*").Where("l.node_id IN ?", ids).Scan(&rows).Error; e != nil {
		return e
	}
	owned := map[string]bool{}
	for _, l := range rows {
		if l.UserID == user && l.SessionID != nil && *l.SessionID == access.SessionID && l.SessionGeneration == access.Generation && access.Collaboration.Locks[l.NodeID] == l.Generation {
			owned[l.NodeID] = true
		}
	}
	for _, nodeID := range ids {
		if !owned[nodeID] {
			return ErrNodeLocked
		}
	}
	return nil
}
func invalidateCanvas(tx *gorm.DB, id string) error {
	body, _ := json.Marshal(map[string]any{"channel": "canvas:" + id, "data": map[string]string{"type": "changed"}})
	return tx.Table("centrifugo_outbox").Create(map[string]any{"method": "publish", "payload": string(body)}).Error
}
func (s *Service) LockNodes(ctx context.Context, user, id string, in LockInput) error {
	if len(in.NodeIDs) == 0 || len(in.NodeIDs) > 1000 || !distinct(in.NodeIDs) || in.Release && in.Restore {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, e := lockCanvas(tx, user, id, true)
		if e != nil {
			return e
		}
		if !teamCanvas(row) {
			return ErrInvalid
		}
		if e = checkAccess(tx, user, id, in.Access); e != nil {
			return e
		}
		var live []NodeLock
		if e = liveLockQuery(tx, id).Select("l.*").Where("l.node_id IN ?", in.NodeIDs).Scan(&live).Error; e != nil {
			return e
		}
		for _, l := range live {
			if !in.Release && (l.UserID != user || l.SessionID == nil || *l.SessionID != in.SessionID || l.SessionGeneration != in.Generation) {
				return ErrNodeLocked
			}
		}
		current, e := now(tx)
		if e != nil {
			return e
		}
		for _, nodeID := range in.NodeIDs {
			if in.Release {
				if in.Collaboration == nil {
					return ErrReadOnly
				}
				if e = tx.Model(&NodeLock{}).Where("canvas_id=? AND node_id=? AND user_id=? AND session_id=? AND session_generation=? AND generation=?", id, nodeID, user, in.SessionID, in.Generation, in.Collaboration.Locks[nodeID]).Updates(map[string]any{"session_id": nil, "expires_at": current}).Error; e != nil {
					return e
				}
				continue
			}
			var n int64
			if e = tx.Model(&nodeRow{}).Where("canvas_id=? AND id=?", id, nodeID).Count(&n).Error; e != nil {
				return e
			}
			if n != 1 {
				if !in.Restore {
					return ErrNotFound
				}
				if e = tx.Model(&entityVersion{}).Where("canvas_id=? AND kind='node' AND entity_id=? AND deleted", id, nodeID).Count(&n).Error; e != nil {
					return e
				}
				if n != 1 {
					return ErrNotFound
				}
			}
			var l NodeLock
			e = tx.First(&l, "canvas_id=? AND node_id=?", id, nodeID).Error
			if e != nil && !errors.Is(e, gorm.ErrRecordNotFound) {
				return e
			}
			same := false
			for _, v := range live {
				if v.NodeID == nodeID {
					same = true
				}
			}
			if !same {
				l.Generation++
			}
			l.CanvasID, l.NodeID, l.UserID, l.SessionID, l.SessionGeneration, l.ExpiresAt = id, nodeID, user, &in.SessionID, in.Generation, current.Add(LeaseTTL)
			if e = tx.Save(&l).Error; e != nil {
				return e
			}
		}
		return invalidateCanvas(tx, id)
	})
}
func loadVersions(tx *gorm.DB, id string, nodes map[string]Node, edges map[string]Edge) error {
	var rows []entityVersion
	if e := tx.Where("canvas_id=? AND NOT deleted", id).Find(&rows).Error; e != nil {
		return e
	}
	for _, v := range rows {
		if v.Kind == "node" {
			n, ok := nodes[v.EntityID]
			if ok {
				n.Version = v.Version
				nodes[v.EntityID] = n
			}
		} else {
			n, ok := edges[v.EntityID]
			if ok {
				n.Version = v.Version
				edges[v.EntityID] = n
			}
		}
	}
	return nil
}
func (s *Service) Sync(ctx context.Context, user, id string, in SyncInput) (CollaborationSync, error) {
	out := CollaborationSync{Locks: []NodeLock{}, Peers: []Collaborator{}, Events: []BatchResult{}}
	if in.After < 0 {
		return out, ErrInvalid
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, e := lockCanvas(tx, user, id, false)
		if e != nil {
			return e
		}
		if !teamCanvas(row) {
			return ErrInvalid
		}
		p, e := s.Context(tx, user, id, scope.Read)
		if e != nil {
			return e
		}
		if e = checkSession(tx, p, id, in.Access); e != nil {
			return e
		}
		out.CanEdit, out.Revision = row.CanEdit, row.Revision
		if in.After > row.Revision {
			return ErrConflict
		}
		if e = liveLockQuery(tx, id).Select("l.*,u.email AS name").Scan(&out.Locks).Error; e != nil {
			return e
		}
		if e = tx.Table("canvas_collaboration_sessions s").Select("s.session_id,s.user_id,u.email AS name").Joins("JOIN users u ON u.id=s.user_id AND NOT u.disabled").Joins("JOIN team_members m ON m.team_id=? AND m.user_id=s.user_id AND m.active AND m.version=s.membership_version", p.TeamID).Where("s.canvas_id=? AND s.expires_at>clock_timestamp()", id).Order("s.user_id,s.session_id").Limit(100).Scan(&out.Peers).Error; e != nil {
			return e
		}
		if in.After == row.Revision {
			return nil
		}
		var events []struct {
			Revision int64
			Payload  string
		}
		if e = tx.Table("canvas_change_events").Where("canvas_id=? AND revision>?", id, in.After).Order("revision").Limit(101).Find(&events).Error; e != nil {
			return e
		}
		if len(events) > 0 && len(events) <= 100 && int64(len(events)) == row.Revision-in.After && events[0].Revision == in.After+1 && events[len(events)-1].Revision == row.Revision {
			for _, ev := range events {
				var b BatchResult
				if json.Unmarshal([]byte(ev.Payload), &b) != nil {
					return errors.New("invalid_canvas_event")
				}
				b.Canvas.CanEdit = row.CanEdit
				b.Nodes.Created, e = NodeViews(tx, user, b.Nodes.Created, row.ScopeID)
				if e != nil {
					return e
				}
				b.Nodes.Updated, e = NodeViews(tx, user, b.Nodes.Updated, row.ScopeID)
				if e != nil {
					return e
				}
				out.Events = append(out.Events, b)
			}
			return nil
		}
		nodes, edges, e := readGraph(tx, id)
		if e != nil {
			return e
		}
		list := []Node{}
		links := []Edge{}
		for _, n := range nodes {
			list = append(list, n)
		}
		for _, v := range edges {
			links = append(links, v)
		}
		list, e = NodeViews(tx, user, list, row.ScopeID)
		if e != nil {
			return e
		}
		out.Snapshot = &Document{Canvas: row, Nodes: list, Edges: links, Viewport: viewport(row)}
		return nil
	})
	return out, e
}

// Socket proxy authorization uses the same page and current membership checks.
func (s *Service) AuthorizeRoom(ctx context.Context, user, id string, access Access) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, e := lockCanvas(tx, user, id, false)
		if e != nil {
			return e
		}
		if !teamCanvas(row) {
			return ErrInvalid
		}
		p, e := s.Context(tx, user, id, scope.Read)
		if e != nil {
			return e
		}
		return checkSession(tx, p, id, access)
	})
}

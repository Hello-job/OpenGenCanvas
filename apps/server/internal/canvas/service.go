package canvas

import (
	"context"
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"openmera.local/server/internal/platform"
	"openmera.local/server/internal/scope"
	"openmera.local/server/internal/studio"
	"time"
)

type Service struct {
	DB           *gorm.DB
	ScriptResult func(*gorm.DB, string, string) (ScriptResult, error)
}

func New(db *gorm.DB) *Service { return &Service{DB: db} }
func lookupError(e error) error {
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return ErrNotFound
	}
	return e
}

// Resolve scope before taking the canvas lock: every member mutation locks the
// team first, so resource authorization and row writes share a consistent order.
func lockCanvas(tx *gorm.DB, user, id string, write bool) (Summary, error) {
	if !validID(id) {
		return Summary{}, ErrNotFound
	}
	action := scope.Read
	if write {
		action = scope.Write
	}
	p, err := scope.Resource(tx, user, "canvases", id, action)
	if errors.Is(err, scope.ErrNotFound) {
		return Summary{}, ErrNotFound
	}
	if err != nil {
		return Summary{}, err
	}
	strength := "SHARE"
	if write {
		strength = "UPDATE"
	}
	var row Summary
	if err = tx.Clauses(clause.Locking{Strength: strength}).First(&row, "id=? AND scope_id=?", id, p.ID).Error; err != nil {
		return row, lookupError(err)
	}
	row.CanEdit = p.Permissions.Write
	row.MembershipVersion = p.MembershipVersion
	return row, nil
}

// Context authorizes a canvas scope before callers acquire quota or row locks.
func (s *Service) Context(tx *gorm.DB, user, id string, action scope.Action) (scope.Principal, error) {
	if !validID(id) {
		return scope.Principal{}, ErrNotFound
	}
	p, err := scope.Resource(tx, user, "canvases", id, action)
	if errors.Is(err, scope.ErrNotFound) {
		err = ErrNotFound
	}
	return p, err
}
func now(tx *gorm.DB) (time.Time, error) {
	var value time.Time
	e := tx.Raw("SELECT clock_timestamp()").Scan(&value).Error
	return value, e
}
func (s *Service) Create(ctx context.Context, user, id, name string, scopeIDs ...string) (Summary, error) {
	return s.create(ctx, user, id, name, nil, scopeIDs...)
}

func (s *Service) create(
	ctx context.Context, user, id, name string, project *StudioProjectInput, scopeIDs ...string,
) (Summary, error) {
	if !validID(id) || !nameOK(name) || len(scopeIDs) > 1 {
		return Summary{}, ErrInvalid
	}
	scopeID := scope.PersonalID(user)
	if len(scopeIDs) == 1 {
		scopeID = scopeIDs[0]
	}
	row := Summary{ID: id, OwnerID: user, ScopeID: scopeID, Name: name, ViewportZoom: 1}
	if project != nil {
		briefID := studio.NewID()
		row.StudioBriefNodeID = &briefID
		row.StudioKind, row.StudioInputHash = project.Kind, project.digest()
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if scopeID == scope.PersonalID(user) {
			if err := scope.EnsurePersonal(tx, user); err != nil {
				return err
			}
		}
		p, err := scope.Resolve(tx, user, scopeID, scope.Write)
		if err != nil {
			return err
		}
		row.CanEdit = p.Permissions.Write
		row.MembershipVersion = p.MembershipVersion
		if err = scope.LockResources(tx, scopeID); err != nil {
			return err
		}
		var old Summary
		err = tx.First(&old, "id=?", id).Error
		if err == nil {
			return resumeCanvas(&row, old)
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		setting, err := platform.Read(tx)
		if err != nil {
			return err
		}
		if err = platform.CreateCanvas(tx, user, setting.Policy, scopeID); err != nil {
			return err
		}
		if err = tx.Create(&row).Error; err != nil || project == nil {
			return err
		}
		return project.seed(ctx, tx, user, &row)
	})
	return row, err
}

// Retry returns the current canvas while preserving its original creation identity.
func resumeCanvas(row *Summary, old Summary) error {
	if old.ScopeID != row.ScopeID || old.OwnerID != row.OwnerID {
		return ErrNotFound
	}
	if row.StudioKind != "" && old.StudioInputHash != row.StudioInputHash {
		return ErrConflict
	}
	old.CanEdit, old.MembershipVersion = row.CanEdit, row.MembershipVersion
	*row = old
	return nil
}
func (s *Service) List(ctx context.Context, user string, scopeIDs ...string) ([]Summary, error) {
	return s.ListStudio(ctx, user, "", scopeIDs...)
}

func (s *Service) ListStudio(ctx context.Context, user, studioKind string, scopeIDs ...string) ([]Summary, error) {
	rows := []Summary{}
	if studioKind != "" && studioKind != "drama" && studioKind != "marketing" {
		return rows, ErrInvalid
	}
	if len(scopeIDs) > 1 {
		return rows, ErrInvalid
	}
	scopeID := scope.PersonalID(user)
	if len(scopeIDs) == 1 {
		scopeID = scopeIDs[0]
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if scopeID == scope.PersonalID(user) {
			if err := scope.EnsurePersonal(tx, user); err != nil {
				return err
			}
		}
		p, err := scope.Resolve(tx, user, scopeID, scope.Read)
		if err != nil {
			return err
		}
		q := tx.Where("scope_id=?", scopeID)
		if studioKind != "" {
			q = q.Where("studio_kind IN ?", []string{studioKind, "commerce-drama"})
		}
		if err = q.Order("updated_at DESC,id DESC").Limit(100).Find(&rows).Error; err != nil {
			return err
		}
		for i := range rows {
			rows[i].CanEdit = p.Permissions.Write
			rows[i].MembershipVersion = p.MembershipVersion
		}
		if studioKind == "" && len(rows) > 0 {
			return loadRecentCovers(tx, scopeID, rows[:min(5, len(rows))])
		}
		return nil
	})
	return rows, err
}
func readGraph(tx *gorm.DB, id string) (map[string]Node, map[string]Edge, error) {
	nr := []nodeRow{}
	er := []edgeRow{}
	if e := tx.Where("canvas_id = ?", id).Find(&nr).Error; e != nil {
		return nil, nil, e
	}
	if e := tx.Where("canvas_id = ?", id).Find(&er).Error; e != nil {
		return nil, nil, e
	}
	nodes := map[string]Node{}
	edges := map[string]Edge{}
	for _, r := range nr {
		n := Node{ID: r.ID, Type: r.Type, SchemaVersion: r.SchemaVersion, Name: r.Name, Position: Point{r.PositionX, r.PositionY}, Size: Size{r.Width, r.Height}, ZIndex: r.ZIndex}
		if json.Unmarshal([]byte(r.Data), &n.Data) != nil {
			return nil, nil, errors.New("invalid_stored_canvas")
		}
		if r.LastTaskID != nil {
			n.TaskID = *r.LastTaskID
		}
		nodes[n.ID] = n
	}
	for _, r := range er {
		edges[r.ID] = Edge{ID: r.ID, Source: r.SourceNodeID, Target: r.TargetNodeID, SourcePort: r.SourcePortID, TargetPort: r.TargetPortID, Order: r.InputOrder}
	}
	if e := loadVersions(tx, id, nodes, edges); e != nil {
		return nil, nil, e
	}
	return nodes, edges, nil
}

// NodeViews adds only account-owned asset metadata to read responses.
// Callers must keep this projection out of persisted operation batches.
func NodeViews(tx *gorm.DB, user string, nodes []Node, scopeIDs ...string) ([]Node, error) {
	scopeID := scope.PersonalID(user)
	if len(scopeIDs) > 0 {
		scopeID = scopeIDs[0]
	}
	byID := map[string]Asset{}
	for _, kind := range []string{"image", "video", "audio"} {
		ids := []string{}
		for _, n := range nodes {
			ids = append(ids, nodeAssetsByKind(n, kind)...)
		}
		if len(ids) == 0 {
			continue
		}
		assets := []Asset{}
		if e := tx.Table(kind+"_assets").Where("scope_id = ? AND id IN ?", scopeID, ids).Find(&assets).Error; e != nil {
			return nil, e
		}
		for _, a := range assets {
			a.URL = "/api/v1/" + kind + "-assets/" + a.ID
			byID[kind+":"+a.ID] = a
		}
	}
	for i, n := range nodes {
		if n.Data.Script != nil {
			for _, kind := range []string{"image", "video"} {
				for _, id := range nodeAssetsByKind(n, kind) {
					if a, ok := byID[kind+":"+id]; ok {
						nodes[i].ScriptAssets = append(nodes[i].ScriptAssets, a)
					}
				}
			}
		}
		if n.Data.Director != nil {
			seen := map[string]bool{}
			for _, object := range directorModels(n) {
				if seen[object.ModelAssetID] {
					continue
				}
				seen[object.ModelAssetID] = true
				model, err := studio.DirectorModelInput(tx, user, object.ModelAssetID, object.ModelProjectID)
				if err != nil {
					return nil, err
				}
				nodes[i].DirectorModels = append(nodes[i].DirectorModels, model.Asset)
			}
			for _, id := range nodeAssetIDs(n) {
				if a, ok := byID["image:"+id]; ok {
					nodes[i].DirectorAssets = append(nodes[i].DirectorAssets, a)
				}
			}
		}
		if doc := n.Data.LayerComposition; doc != nil {
			for _, l := range doc.Layers {
				if a, ok := byID["image:"+l.AssetID]; ok {
					nodes[i].LayerAssets = append(nodes[i].LayerAssets, a)
				}
			}
		}
		if a, ok := byID[n.Type+":"+n.Data.AssetID]; ok {
			nodes[i].Result = &a
		}
	}
	return nodes, nil
}
func viewport(row Summary) Viewport { return Viewport{row.ViewportX, row.ViewportY, row.ViewportZoom} }
func (s *Service) Get(ctx context.Context, user, id string) (Document, error) {
	var out Document
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, e := lockCanvas(tx, user, id, false)
		if e != nil {
			return e
		}
		nodes, edges, e := readGraph(tx, id)
		if e != nil {
			return e
		}
		list := make([]Node, 0, len(nodes))
		for _, n := range nodes {
			list = append(list, n)
		}
		list, e = NodeViews(tx, user, list, row.ScopeID)
		if e != nil {
			return e
		}
		links := make([]Edge, 0, len(edges))
		for _, edge := range edges {
			links = append(links, edge)
		}
		out = Document{Canvas: row, Viewport: viewport(row), Nodes: list, Edges: links}
		return nil
	})
	return out, e
}
func checkAccess(tx *gorm.DB, user, id string, access Access) error {
	p, err := scope.Resource(tx, user, "canvases", id, scope.Write)
	if err != nil {
		return err
	}
	if p.Kind == "team" {
		return checkTeamSession(tx, p, id, access)
	}
	if !validID(access.SessionID) || access.Generation < 1 {
		return ErrReadOnly
	}
	var lease leaseRow
	if e := tx.First(&lease, "canvas_id = ?", id).Error; e != nil {
		if errors.Is(e, gorm.ErrRecordNotFound) {
			return ErrReadOnly
		}
		return e
	}
	current, e := now(tx)
	if e != nil {
		return e
	}
	if lease.UserID == nil || *lease.UserID != user || lease.MembershipVersion != p.MembershipVersion || lease.SessionID == nil || *lease.SessionID != access.SessionID || lease.Generation != access.Generation || !lease.ExpiresAt.After(current) {
		return ErrReadOnly
	}
	return nil
}
func (s *Service) Claim(ctx context.Context, user, id string, in LeaseInput) (Lease, error) {
	if !validID(in.SessionID) {
		return Lease{}, ErrInvalid
	}
	var result Lease
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		p, e := s.Context(tx, user, id, scope.Read)
		if e != nil {
			return e
		}
		if p.Kind == "team" {
			if _, e = lockCanvas(tx, user, id, p.Permissions.Write); e != nil {
				return e
			}
			result, e = claimTeam(tx, p, id, in)
			return e
		}
		if !p.Permissions.Write {
			current, e := now(tx)
			result = Lease{Editable: false, ExpiresAt: current}
			return e
		}
		if _, e = lockCanvas(tx, user, id, true); e != nil {
			return e
		}
		lease := leaseRow{CanvasID: id}
		if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&lease).Error; e != nil {
			return e
		}
		if e := tx.First(&lease, "canvas_id = ?", id).Error; e != nil {
			return e
		}
		current, e := now(tx)
		if e != nil {
			return e
		}
		// A removed, demoted or disabled member cannot keep a team canvas occupied.
		if lease.UserID != nil && lease.SessionID != nil {
			var count int64
			q := tx.Table("users u").Where("u.id=? AND NOT u.disabled", *lease.UserID)
			if p.Kind == "team" {
				q = q.Joins("JOIN team_members m ON m.user_id=u.id").Where("m.team_id=? AND m.active AND m.version=? AND m.role IN ('admin','editor')", p.TeamID, lease.MembershipVersion)
			} else {
				q = q.Where("u.id=?", user)
			}
			if e := q.Count(&count).Error; e != nil {
				return e
			}
			if count != 1 {
				lease.SessionID = nil
			}
		}
		same := lease.UserID != nil && *lease.UserID == user && lease.MembershipVersion == p.MembershipVersion && lease.SessionID != nil && *lease.SessionID == in.SessionID
		if same && lease.ExpiresAt.After(current) && in.Generation != lease.Generation {
			return ErrReadOnly
		}
		if !same && lease.SessionID != nil && lease.ExpiresAt.After(current) && !in.Takeover {
			result = Lease{CanEdit: true, Editable: false, ExpiresAt: lease.ExpiresAt}
			return nil
		}
		if !same || !lease.ExpiresAt.After(current) {
			lease.Generation++
		}
		lease.UserID = &user
		lease.MembershipVersion = p.MembershipVersion
		lease.SessionID = &in.SessionID
		lease.ExpiresAt = current.Add(LeaseTTL)
		if e := tx.Save(&lease).Error; e != nil {
			return e
		}
		result = Lease{CanEdit: true, Editable: true, Generation: lease.Generation, ExpiresAt: lease.ExpiresAt}
		return nil
	})
	return result, e
}
func (s *Service) Release(ctx context.Context, user, id string, in Access) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row, e := lockCanvas(tx, user, id, false)
		if e != nil {
			return e
		}
		if teamCanvas(row) {
			if e = tx.Model(&collaborationSession{}).Where("canvas_id=? AND session_id=? AND user_id=? AND generation=?", id, in.SessionID, user, in.Generation).Update("expires_at", gorm.Expr("clock_timestamp()")).Error; e != nil {
				return e
			}
			if e = tx.Model(&NodeLock{}).Where("canvas_id=? AND session_id=? AND user_id=? AND session_generation=?", id, in.SessionID, user, in.Generation).Updates(map[string]any{"session_id": nil, "expires_at": gorm.Expr("clock_timestamp()")}).Error; e != nil {
				return e
			}
			return invalidateCanvas(tx, id)
		}
		return tx.Model(&leaseRow{}).Where("canvas_id = ? AND session_id = ? AND generation = ? AND user_id=?", id, in.SessionID, in.Generation, user).Updates(map[string]any{"session_id": nil, "expires_at": gorm.Expr("clock_timestamp()")}).Error
	})
}
func (s *Service) SaveResult(ctx context.Context, user, id, requestID string) (BatchResult, error) {
	var response BatchResult
	if !validID(requestID) {
		return response, ErrNotFound
	}
	e := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		current, e := lockCanvas(tx, user, id, false)
		if e != nil {
			return e
		}
		var row saveRow
		if e := tx.First(&row, "canvas_id = ? AND request_id = ? AND user_id=?", id, requestID, user).Error; e != nil {
			return lookupError(e)
		}
		if err := json.Unmarshal([]byte(row.Response), &response); err != nil {
			return err
		}
		response.Canvas.ScopeID = current.ScopeID
		response.Canvas.CanEdit = current.CanEdit
		return nil
	})
	return response, e
}

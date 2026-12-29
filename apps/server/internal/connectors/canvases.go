package connectors

import (
	"context"
	"strings"

	"opengencanvas.local/server/internal/canvas"
)

// TargetCanvas applies the consent boundary. Ownership is still checked by the
// canvas service when reading or freezing task input; IDs are never authority.
func (g Grant) TargetCanvas(requested *string) (string, error) {
	if requested != nil && *requested != "" && !validUUID(*requested) {
		return "", ErrInvalid
	}
	if g.AccountAccess {
		if requested != nil {
			return *requested, nil
		}
		return "", nil
	}
	if g.CanvasID != nil {
		if requested != nil && *requested != *g.CanvasID {
			return "", ErrNotFound
		}
		return *g.CanvasID, nil
	}
	if requested != nil && *requested != "" {
		return "", ErrNotFound
	}
	return "", nil
}

type CanvasPage struct {
	Canvases   []canvas.Summary `json:"canvases"`
	NextOffset int              `json:"nextOffset"`
	HasMore    bool             `json:"hasMore"`
}

func (d *Delegator) Canvases(ctx context.Context, g Grant, query string, offset int) (CanvasPage, error) {
	out := CanvasPage{Canvases: []canvas.Summary{}}
	if offset < 0 || offset > 100000 || len(query) > 100 {
		return out, ErrInvalid
	}
	q := d.OAuth.DB.ORM.WithContext(ctx).Where("owner_id = ?", g.UserID)
	if !g.AccountAccess {
		if g.CanvasID == nil {
			return out, nil
		}
		q = q.Where("id = ?", *g.CanvasID)
	}
	if query = strings.TrimSpace(query); query != "" {
		query = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(query)
		q = q.Where("name ILIKE ?", "%"+query+"%")
	}
	if e := q.Order("id").Offset(offset).Limit(51).Find(&out.Canvases).Error; e != nil {
		return out, e
	}
	out.HasMore = len(out.Canvases) > 50
	if out.HasMore {
		out.Canvases = out.Canvases[:50]
	}
	out.NextOffset = offset + len(out.Canvases)
	return out, nil
}

func (d *Delegator) Context(ctx context.Context, g Grant, requested *string, offset int) (map[string]any, error) {
	if offset < 0 || offset > 100000 {
		return nil, ErrInvalid
	}
	id, e := g.TargetCanvas(requested)
	if e != nil {
		return nil, e
	}
	if id == "" {
		return map[string]any{"canvasId": nil, "accountAccess": g.AccountAccess}, nil
	}
	doc, e := canvas.New(d.OAuth.DB.ORM).Get(ctx, g.UserID, id)
	if e != nil {
		return nil, e
	}
	start := min(offset, len(doc.Nodes))
	end := min(start+100, len(doc.Nodes))
	nodes := []map[string]any{}
	for _, n := range doc.Nodes[start:end] {
		nodes = append(nodes, map[string]any{"id": n.ID, "type": n.Type, "name": n.Name})
	}
	return map[string]any{
		"canvasId":   id,
		"name":       doc.Canvas.Name,
		"revision":   doc.Canvas.Revision,
		"nodes":      nodes,
		"total":      len(doc.Nodes),
		"nextOffset": end,
		"hasMore":    end < len(doc.Nodes),
	}, nil
}

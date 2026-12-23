package canvas

var groupColors = map[string]bool{
	"transparent": true,
	"#a3e635":     true,
	"#2dd4bf":     true,
	"#6366f1":     true,
	"#783f31":     true,
	"#fecaca":     true,
	"#fef3c7":     true,
	"#bbf7d0":     true,
	"#a5f3fc":     true,
	"#c7d2fe":     true,
	"#fbcfe8":     true,
	"#ffffff":     true,
	"#9ca3af":     true,
	"#ef4444":     true,
	"#f97316":     true,
	"#06b6d4":     true,
	"#ec4899":     true,
	"#f59e0b":     true,
	"#22c55e":     true,
	"#3b82f6":     true,
	"#a855f7":     true,
	"#5f2d24":     true,
	"#ff7850":     true,
	"#febb34":     true,
	"#b6e833":     true,
	"#31ef54":     true,
	"#0df1b7":     true,
	"#20c6eb":     true,
	"#4685fe":     true,
	"#8351fc":     true,
	"#e043e3":     true,
	"#ff44a1":     true,
	"#ff4d63":     true,
	"#d6d7d9":     true,
	"#faf6d2":     true,
	"#d1f7d6":     true,
	"#ccebf7":     true,
	"#d6cdf7":     true,
	"#fad2e7":     true,
}
var storyboardRatios = map[string]bool{"16:9": true, "9:16": true, "1:1": true, "4:3": true, "3:4": true, "3:2": true, "2:3": true}

func groupDataOK(n Node) bool {
	if !containerNode(n) {
		return n.Data.Group == nil && n.Data.Storyboard == nil
	}
	if n.Data.Text != "" || n.Data.Prompt != "" || n.Data.Generation != nil || n.Data.AssetID != "" || n.Data.Repaint != nil || n.TaskID != "" {
		return false
	}
	if n.Type == "group" {
		g := n.Data.Group
		return g != nil && n.Data.Storyboard == nil && g.Members != nil && len(g.Members) <= 999 && groupColors[g.Color] && scriptGroupSourceOK(g)
	}
	g := n.Data.Storyboard
	return n.Data.Group == nil && g != nil && g.Rows >= 1 && g.Rows <= 5 && g.Columns >= 1 && g.Columns <= 5 && len(g.Slots) == g.Rows*g.Columns && g.CellWidth >= 100 && finite(g.CellWidth, 600) && storyboardRatios[g.AspectRatio]
}

// Membership is authoritative only inside this locked canvas; containers cannot nest or share members.
func groupMembersOK(nodes map[string]Node) bool {
	claimed := map[string]bool{}
	for _, n := range nodes {
		ids := []string{}
		if n.Data.Group != nil {
			ids = n.Data.Group.Members
			if source := n.Data.Group.ScriptSource; source != nil {
				if origin, exists := nodes[source.NodeID]; exists && origin.Type != "script" {
					return false
				}
				for _, id := range ids {
					child, exists := nodes[id]
					expected := "image"
					if source.Kind == "video" {
						expected = "video"
					}
					if !exists || child.Type != expected {
						return false
					}
				}
			}
		}
		if n.Data.Storyboard != nil {
			for _, slot := range n.Data.Storyboard.Slots {
				if slot != nil {
					ids = append(ids, *slot)
				}
			}
		}
		for _, id := range ids {
			child, ok := nodes[id]
			if !validID(id) || !ok || claimed[id] || containerNode(child) || (n.Type == "storyboard" && child.Type != "image") {
				return false
			}
			claimed[id] = true
		}
	}
	return true
}

func scriptGroupSourceOK(group *GroupData) bool {
	source := group.ScriptSource
	if source == nil {
		return true
	}
	if source.Sequence != nil && (*source.Sequence < 1 || *source.Sequence > 9007199254740991) {
		return false
	}
	if !validID(source.NodeID) || source.Revision < 1 || (source.Kind != "assets" && source.Kind != "image" && source.Kind != "video") || source.ItemIDs == nil || len(source.ItemIDs) != len(group.Members) || len(source.ItemIDs) > 100 {
		return false
	}
	if source.SourceImageVersionIDs != nil {
		if source.Kind != "video" || len(source.SourceImageVersionIDs) != len(source.ItemIDs) {
			return false
		}
		for _, id := range source.SourceImageVersionIDs {
			if id != nil && !validID(*id) {
				return false
			}
		}
	}
	seen := map[string]bool{}
	for _, id := range source.ItemIDs {
		if !validID(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}

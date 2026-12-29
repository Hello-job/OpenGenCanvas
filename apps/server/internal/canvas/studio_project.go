package canvas

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strings"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/studio"
)

type StudioProjectInput struct {
	ScopeID          string `json:"scopeId"`
	Kind             string `json:"kind"`
	Name             string `json:"name"`
	Brief            string `json:"brief"`
	ReferenceAssetID string `json:"referenceAssetId,omitempty"`
	CharacterAssetID string `json:"characterAssetId,omitempty"`
	VideoAssetID     string `json:"videoAssetId,omitempty"`
	ProductAssetID   string `json:"productAssetId,omitempty"`
}

func (in StudioProjectInput) valid() bool {
	if in.ScopeID == "" || len([]rune(in.Brief)) > 8000 || strings.ContainsRune(in.Brief, 0) {
		return false
	}
	hasBrief := strings.TrimSpace(in.Brief) != ""
	switch in.Kind {
	case "drama":
		if !hasBrief || in.ProductAssetID != "" {
			return false
		}
	case "commerce-drama":
		if in.ProductAssetID == "" {
			return false
		}
	case "marketing":
		if !hasBrief && in.ProductAssetID == "" && in.CharacterAssetID == "" {
			return false
		}
	default:
		return false
	}

	for _, id := range []string{in.ReferenceAssetID, in.CharacterAssetID, in.ProductAssetID, in.VideoAssetID} {
		if id != "" && !validID(id) {
			return false
		}
	}
	return true
}
func (in StudioProjectInput) digest() string {
	raw, _ := json.Marshal(in)
	hash := sha256.Sum256(raw)
	return hex.EncodeToString(hash[:])
}

func (s *Service) CreateStudioProject(ctx context.Context, user, id string, in StudioProjectInput) (Summary, error) {
	if !in.valid() {
		return Summary{}, ErrInvalid
	}
	return s.create(ctx, user, id, in.Name, &in, in.ScopeID)
}

// Save through the regular graph, asset-index, revision and lease rules, inside the creation transaction.
func (in StudioProjectInput) seed(ctx context.Context, tx *gorm.DB, user string, row *Summary) error {
	service := New(tx)
	access := Access{SessionID: studio.NewID()}
	lease, err := service.Claim(ctx, user, row.ID, LeaseInput{SessionID: access.SessionID})
	if err != nil {
		return err
	}
	access.Generation = lease.Generation
	if lease.Collaboration {
		access.Collaboration = &WriteContext{Protocol: 1,
			Nodes: map[string]int64{}, Edges: map[string]int64{}, Locks: map[string]int64{}}
	}
	nodes := in.initialNodes(row, lease.Collaboration)
	edges := []Edge{}
	if !lease.Collaboration {
		for _, node := range nodes {
			if node.Type == "image" || node.Type == "video" {
				edges = append(edges, Edge{ID: studio.NewID(), Source: node.ID, Target: *row.StudioBriefNodeID,
					SourcePort: node.Type, TargetPort: "reference-" + node.Type, Order: len(edges)})
			}
		}
	}
	result, err := service.Save(ctx, user, row.ID,
		Batch{Access: access, RequestID: studio.NewID(),
			Nodes: NodeBatch{Create: nodes}, Edges: EdgeBatch{Create: edges}})
	if err != nil {
		return err
	}
	*row = result.Canvas
	return service.Release(ctx, user, row.ID, access)
}

func (in StudioProjectInput) initialNodes(row *Summary, team bool) []Node {
	assets := []ScriptAsset{}
	nodes := []Node{}
	if in.ProductAssetID != "" {
		nodes = append(nodes, Node{ID: row.ID, Name: "商品", Type: "image", SchemaVersion: 1,
			Position: Point{X: 40, Y: 80}, Size: Size{Width: 240, Height: 240}, Data: Data{AssetID: in.ProductAssetID}})
		assets = append(assets, ScriptAsset{ID: studio.NewID(), Kind: "prop", Name: "商品",
			AssetID: in.ProductAssetID, ImageNodeID: row.ID})
	}
	for _, ref := range []struct{ id, kind, name string }{
		{in.ReferenceAssetID, "image", "参考图"}, {in.CharacterAssetID, "image", "角色"}, {in.VideoAssetID, "video", "参考视频"},
	} {
		if ref.id == "" {
			continue
		}
		node := Node{ID: studio.NewID(), Name: ref.name, Type: ref.kind, SchemaVersion: 1,
			Position: Point{X: 40, Y: 80 + float64(len(nodes))*300},
			Size:     Size{Width: 240, Height: 240}, Data: Data{AssetID: ref.id}}
		nodes = append(nodes, node)
		if ref.name == "角色" {
			assets = append(assets, ScriptAsset{ID: studio.NewID(), Kind: "character",
				Name: ref.name, AssetID: ref.id, ImageNodeID: node.ID})
		}
	}
	x := 40.0
	if len(nodes) > 0 {
		x = 340
	}
	brief := Node{ID: *row.StudioBriefNodeID, Name: "剧本", Type: "script", SchemaVersion: 1,
		Position: Point{X: x, Y: 80},
		Size:     Size{Width: 860, Height: 420},
		Data: Data{Script: &ScriptDocument{SchemaVersion: 1, Revision: 1, Brief: in.Brief,
			Assets: assets, Shots: []ScriptShot{{ID: studio.NewID(), Duration: 5, AssetIDs: []string{}}}}}}
	if team {
		brief.Type = "text"
		brief.Size = Size{Width: 480, Height: 320}
		brief.Data = Data{Text: in.Brief}
		if in.Kind != "marketing" {
			grid := StoryboardData{Rows: 2, Columns: 2, AspectRatio: "16:9", CellWidth: 280, Slots: make([]*string, 4)}
			nodes = append(nodes, Node{ID: studio.NewID(), Name: "分镜", Type: "storyboard", SchemaVersion: 1,
				Position: Point{X: x, Y: 470}, Size: Size{Width: 560, Height: 315}, Data: Data{Storyboard: &grid}})
		}
	}
	return append(nodes, brief)
}

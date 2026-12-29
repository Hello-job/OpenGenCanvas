package generation

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/canvas"
)

const nodeHistoryPageSize = 20

type NodeGenerationBatch struct {
	TaskID           string         `json:"taskId"`
	CreatedAt        time.Time      `json:"createdAt"`
	ModelID          string         `json:"modelId"`
	ModelName        string         `json:"modelName"`
	TemplateRevision string         `json:"templateRevision"`
	Parameters       map[string]any `json:"parameters"`
	NodePrompt       *string        `json:"nodePrompt,omitempty"`
	Assets           []Asset        `json:"assets"`
}

type NodeGenerationHistory struct {
	Kind           string                `json:"kind"`
	TotalBatches   int                   `json:"totalBatches"`
	TotalAssets    int                   `json:"totalAssets"`
	CurrentAssetID string                `json:"currentAssetId,omitempty"`
	CurrentBatch   *NodeGenerationBatch  `json:"currentBatch,omitempty"`
	Batches        []NodeGenerationBatch `json:"batches"`
	NextCursor     string                `json:"nextCursor,omitempty"`
}

func (s *Service) NodeGenerationHistory(
	ctx context.Context,
	user, canvasID, nodeID, cursor string,
	scopeIDs []string,
) (NodeGenerationHistory, error) {
	var out NodeGenerationHistory
	if s.Canvases == nil {
		return out, canvas.ErrNotFound
	}
	at, taskID, err := parseNodeHistoryCursor(cursor)
	if err != nil {
		return out, err
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		scopeID, kind, current, err := s.Canvases.GenerationHistoryNode(tx, user, canvasID, nodeID)
		if err != nil {
			return err
		}
		if len(scopeIDs) != 0 && scopeIDs[0] != scopeID {
			return canvas.ErrNotFound
		}
		out.Kind, out.CurrentAssetID = kind, current
		return readNodeGenerationHistory(tx, scopeID, canvasID, nodeID, at, taskID, &out)
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	return out, err
}

func parseNodeHistoryCursor(cursor string) (time.Time, string, error) {
	if cursor == "" {
		return time.Time{}, "", nil
	}
	raw, id, _ := strings.Cut(cursor, "|")
	at, err := time.Parse(time.RFC3339Nano, raw)
	if err != nil || !validID(id) {
		return time.Time{}, "", canvas.ErrInvalid
	}
	return at, id, nil
}

func readNodeGenerationHistory(
	tx *gorm.DB,
	scopeID, canvasID, nodeID string,
	at time.Time,
	taskID string,
	out *NodeGenerationHistory,
) error {
	base := canvas.GenerationHistoryAssets(tx, out.Kind).
		Where("t.canvas_id=? AND t.node_id=? AND t.scope_id=?", canvasID, nodeID, scopeID)
	var counts struct{ TotalBatches, TotalAssets int }
	if err := base.Session(&gorm.Session{}).
		Select("count(DISTINCT t.id) AS total_batches, count(*) AS total_assets").
		Scan(&counts).Error; err != nil {
		return err
	}
	out.TotalBatches, out.TotalAssets = counts.TotalBatches, counts.TotalAssets
	page := base.Session(&gorm.Session{}).
		Select(
			"DISTINCT t.id, t.created_at, t.model_id, t.model_name," +
				" t.template_revision, t.parameters, t.canvas_node_prompt",
		)
	if taskID != "" {
		page = page.Where("(t.created_at,t.id)<(?,?)", at, taskID)
	}
	tasks := []Task{}
	if err := page.Order("t.created_at DESC, t.id DESC").Limit(nodeHistoryPageSize + 1).Scan(&tasks).Error; err != nil {
		return err
	}
	if len(tasks) > nodeHistoryPageSize {
		tasks = tasks[:nodeHistoryPageSize]
		last := tasks[len(tasks)-1]
		out.NextCursor = last.CreatedAt.Format(time.RFC3339Nano) + "|" + last.ID
	}
	pageCount := len(tasks)
	if taskID == "" && out.CurrentAssetID != "" {
		var current Task
		if err := base.Session(&gorm.Session{}).
			Select(
				"t.id, t.created_at, t.model_id, t.model_name, t.template_revision, t.parameters, t.canvas_node_prompt",
			).
			Where("a.id=?", out.CurrentAssetID).
			Scan(&current).Error; err != nil {
			return err
		}
		if current.ID != "" {
			found := false
			for _, row := range tasks {
				found = found || row.ID == current.ID
			}
			if !found {
				tasks = append(tasks, current)
			}
		}
	}
	batches, err := historyBatches(base, out.Kind, tasks)
	if err != nil {
		return err
	}
	out.Batches = batches[:pageCount]
	if len(batches) > pageCount {
		out.CurrentBatch = &batches[pageCount]
	}
	return nil
}

func historyBatches(base *gorm.DB, kind string, tasks []Task) ([]NodeGenerationBatch, error) {
	batches := make([]NodeGenerationBatch, 0, len(tasks))
	if len(tasks) == 0 {
		return batches, nil
	}
	ids := make([]string, 0, len(tasks))
	for _, task := range tasks {
		ids = append(ids, task.ID)
	}
	assets := []Asset{}
	query := base.Session(&gorm.Session{}).Select("a.*").Where("t.id IN ?", ids).Order("a.task_id")
	if kind != "video" {
		query = query.Order("o.output_index")
	}
	if err := query.Order("a.created_at, a.id").Scan(&assets).Error; err != nil {
		return nil, err
	}
	byTask := map[string][]Asset{}
	for _, asset := range assets {
		asset.URL = "/api/v1/" + kind + "-assets/" + asset.ID
		byTask[asset.TaskID] = append(byTask[asset.TaskID], asset)
	}
	for _, task := range tasks {
		parameters := map[string]any{}
		if err := json.Unmarshal([]byte(task.ParametersJSON), &parameters); err != nil {
			return nil, err
		}
		batches = append(batches, NodeGenerationBatch{
			TaskID:           task.ID,
			CreatedAt:        task.CreatedAt,
			ModelID:          task.ModelID,
			ModelName:        task.ModelName,
			TemplateRevision: task.TemplateRevision,
			Parameters:       parameters,
			NodePrompt:       task.CanvasNodePrompt,
			Assets:           byTask[task.ID],
		})
	}
	return batches, nil
}

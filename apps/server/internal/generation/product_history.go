package generation

import (
	"context"
	"encoding/base64"
	"errors"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/scope"
)

type ProductHistoryBatch struct {
	ID        string    `json:"id"`
	CreatedAt time.Time `json:"createdAt"`
	Tasks     []Task    `json:"tasks"`
}

type ProductHistoryPage struct {
	Batches    []ProductHistoryBatch `json:"batches"`
	NextCursor *string               `json:"nextCursor"`
}

const productBatchKey = "COALESCE(NULLIF(product_set->>'batchId', ''), id::text)"

type productHistoryGroup struct {
	ID, UserID, BatchID string
	CreatedAt           time.Time
}

func productHistoryBase(tx *gorm.DB, scopeID string) *gorm.DB {
	return tx.Model(&Task{}).Where("scope_id=? AND source=? AND kind='image' AND product_set IS NOT NULL",
		scopeID, ImageToolSource)
}

func (s *Service) ProductHistory(ctx context.Context, user string, in ImageToolQuery) (ProductHistoryPage, error) {
	page := ProductHistoryPage{Batches: []ProductHistoryBatch{}}
	if in.ScopeID == "" || len(in.Search) > 300 || len(in.Cursor) > 300 ||
		!validProductTool(in.ProductTool) ||
		(in.Status != "" && in.Status != "active" && in.Status != "succeeded" &&
			in.Status != "failed" && in.Status != "uncertain") {
		return page, ErrInvalid
	}
	before, beforeID, err := parseToolCursor(in.Cursor)
	if err != nil {
		return page, err
	}
	err = s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, user, in.ScopeID, scope.Read); err != nil {
			return err
		}
		q := productHistoryBase(tx, in.ScopeID)
		if in.Legacy {
			q = legacyImageQuery(q)
		}
		q = productHistoryQuery(q, true, in.ProductTool).
			Select("MIN(id::text) AS id, user_id, " + productBatchKey + " AS batch_id, MIN(created_at) AS created_at").
			Group("user_id, " + productBatchKey)
		q = filterProductHistory(q, in)
		if beforeID != "" {
			q = q.Having("MIN(created_at)<? OR (MIN(created_at)=? AND MIN(id::text)<?)", before, before, beforeID)
		}
		groups := []productHistoryGroup{}
		if err := q.Order("created_at DESC, id DESC").Limit(25).Scan(&groups).Error; err != nil {
			return err
		}
		if len(groups) > 24 {
			last := groups[23]
			value := last.CreatedAt.UTC().Format(time.RFC3339Nano) + "|" + last.ID
			cursor := base64.RawURLEncoding.EncodeToString([]byte(value))
			page.NextCursor = &cursor
			groups = groups[:24]
		}
		var err error
		page.Batches, err = s.productHistoryGroups(tx, user, in.ScopeID, groups)
		return err
	})
	return page, err
}

func filterProductHistory(q *gorm.DB, in ImageToolQuery) *gorm.DB {
	if in.Search != "" {
		q = q.Having("BOOL_OR(strpos(lower(user_prompt),lower(?))>0 OR strpos(lower(model_name),lower(?))>0)",
			in.Search, in.Search)
	}
	switch in.Status {
	case "active":
		q = q.Having("BOOL_OR(status IN ?)", active)
	case "succeeded":
		q = q.Having("BOOL_AND(status='succeeded') AND COUNT(*)=MAX((product_set->>'total')::int)")
	case "failed", "uncertain":
		q = q.Having("BOOL_OR(status=?)", in.Status)
	}
	return q
}

func (s *Service) productHistoryGroups(
	tx *gorm.DB, user, scopeID string, groups []productHistoryGroup,
) ([]ProductHistoryBatch, error) {
	batches := make([]ProductHistoryBatch, 0, len(groups))
	if len(groups) == 0 {
		return batches, nil
	}
	keys := make([][]any, 0, len(groups))
	positions := map[string]int{}
	for index, group := range groups {
		keys = append(keys, []any{group.UserID, group.BatchID})
		positions[group.UserID+"\x00"+group.BatchID] = index
		batches = append(batches, ProductHistoryBatch{ID: group.ID, CreatedAt: group.CreatedAt, Tasks: []Task{}})
	}
	rows := []Task{}
	if err := productHistoryBase(tx, scopeID).Where("(user_id, "+productBatchKey+") IN ?", keys).
		Order("(product_set->>'index')::int ASC, id ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	views, err := s.views(tx, user, rows)
	if err != nil {
		return nil, err
	}
	for _, task := range views {
		key := task.ProductSet.BatchID
		if key == "" {
			key = task.ID
		}
		index := positions[task.UserID+"\x00"+key]
		batches[index].Tasks = append(batches[index].Tasks, task)
	}
	return batches, nil
}

func (s *Service) ProductHistoryItem(ctx context.Context, user, scopeID, id string) (ProductHistoryBatch, error) {
	batch := ProductHistoryBatch{}
	if scopeID == "" || !validID(id) {
		return batch, ErrInvalid
	}
	err := s.DB.ORM.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := scope.Resolve(tx, user, scopeID, scope.Read); err != nil {
			return err
		}
		var member productHistoryGroup
		if err := productHistoryBase(tx, scopeID).Where("id=?", id).
			Select("user_id, " + productBatchKey + " AS batch_id").Take(&member).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		group := productHistoryGroup{}
		if err := productHistoryBase(tx, scopeID).
			Where("user_id=? AND "+productBatchKey+"=?", member.UserID, member.BatchID).
			Select("MIN(id::text) AS id, MIN(created_at) AS created_at, user_id, " + productBatchKey + " AS batch_id").
			Group("user_id, " + productBatchKey).Scan(&group).Error; err != nil {
			return err
		}
		var err error
		batches, err := s.productHistoryGroups(tx, user, scopeID, []productHistoryGroup{group})
		if err == nil {
			batch = batches[0]
		}
		return err
	})
	return batch, err
}

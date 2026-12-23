package platform

import (
	"context"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type RouteBlock struct {
	Until  time.Time `json:"until" gorm:"column:open_until"`
	Reason string    `json:"reason"`
	Level  string    `json:"level"`
}

type RouteBlocks struct {
	channels, models map[string]RouteBlock
}

func (b RouteBlocks) For(connection, model string) (RouteBlock, bool) {
	block, ok := b.channels[connection]
	if !ok {
		block, ok = b.models[model]
	}
	return block, ok
}

// Both routing and diagnostics read the same active holds. Keep them out of model revisions.
func ActiveRouteBlocks(tx *gorm.DB) (RouteBlocks, error) {
	var b RouteBlocks
	policy, err := Read(tx)
	if err != nil || policy.Policy.Request.CircuitFailures == 0 {
		return b, err
	}
	now := time.Now().UTC()
	b.channels, err = activeBlocks(tx, "provider_circuits", "connection_id", "channel", now)
	if err != nil {
		return b, err
	}
	b.models, err = activeBlocks(tx, "model_circuits", "model_id", "model", now)
	return b, err
}

func activeBlocks(tx *gorm.DB, table, key, level string, now time.Time) (map[string]RouteBlock, error) {
	var rows []struct {
		ID string
		RouteBlock
	}
	err := tx.Table(table).Select(key+" AS id,open_until,reason").Where("open_until>?", now).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make(map[string]RouteBlock, len(rows))
	for _, r := range rows {
		r.Level = level
		if r.Reason == "" {
			r.Reason = "upstream_failures"
		}
		out[r.ID] = r.RouteBlock
	}
	return out, nil
}

func CheckRoute(tx *gorm.DB, connection, model string, p RequestPolicy) error {
	if err := CheckCircuit(tx, connection, p); err != nil || p.CircuitFailures == 0 || model == "" {
		return err
	}
	var count int64
	err := tx.Table("model_circuits").Where("model_id=? AND open_until>?", model, time.Now().UTC()).Count(&count).Error
	if err != nil {
		return err
	}
	if count != 0 {
		return ErrCircuit
	}
	return nil
}

func CheckCurrentRoute(tx *gorm.DB, connection, model string) error {
	p, err := Read(tx)
	if err != nil {
		return err
	}
	return CheckRoute(tx, connection, model, p.Policy.Request)
}

type modelCircuit struct {
	ModelID         string `gorm:"primaryKey"`
	Failures        int
	WindowStartedAt time.Time
	OpenUntil       *time.Time
	Reason          string
}

func retryDelay(header string, now time.Time) time.Duration {
	value := strings.TrimSpace(header)
	if seconds, err := strconv.ParseInt(value, 10, 64); err == nil && seconds > 0 {
		return time.Duration(min(seconds, 3600)) * time.Second
	}
	if deadline, err := http.ParseTime(value); err == nil && deadline.After(now) {
		return min(deadline.Sub(now), time.Hour)
	}
	return 0
}

// A health write error is an operational failure, never a failure of the paid
// request itself. Surface it separately so its receipt is still checkpointed.
func ObserveRoute(ctx context.Context, db *gorm.DB, connection, model string, p RequestPolicy,
	status int, retryAfter string, failed bool) {
	err := RecordRoute(context.WithoutCancel(ctx), db, connection, model, p, status, retryAfter, failed)
	if err != nil {
		slog.Error("route health write failed", "connection_id", connection, "model_id", model)
	}
}

// Authentication is a channel failure. A missing model or per-model throttling
// must not suppress siblings. Other request validation errors carry no health signal.
func RecordRoute(ctx context.Context, db *gorm.DB, connection, model string, p RequestPolicy,
	status int, retryAfter string, failed bool) error {
	if p.CircuitFailures == 0 {
		return nil
	}
	switch status {
	case 401, 403:
		return recordCircuit(ctx, db, connection, p, true, "authorization", true)
	case 404, 429:
		return recordModel(ctx, db, model, p, status, retryAfter)
	}
	if status >= 400 && status < 500 {
		return nil
	}
	if err := RecordCircuit(ctx, db, connection, p, failed); err != nil {
		return err
	}
	if !failed {
		return recordModel(ctx, db, model, p, 0, "")
	}
	return nil
}

func recordModel(ctx context.Context, db *gorm.DB, id string, p RequestPolicy, status int, retryAfter string) error {
	if id == "" {
		return nil
	}
	bounded, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	tx := db.WithContext(bounded)
	now := time.Now().UTC()
	if status == 0 {
		return tx.Where("model_id=? AND (open_until IS NULL OR open_until<=?)", id, now).Delete(&modelCircuit{}).Error
	}
	return tx.Transaction(func(tx *gorm.DB) error {
		row := modelCircuit{ModelID: id, WindowStartedAt: now}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "model_id=?", id).Error; err != nil {
			return err
		}
		if now.Sub(row.WindowStartedAt) >= time.Minute {
			row.Failures = 0
			row.WindowStartedAt = now
		}
		row.Failures++
		delay := time.Duration(p.CircuitOpenSeconds) * time.Second
		row.Reason = "model_not_found"
		if status == 429 {
			row.Reason = "rate_limited"
			if explicit := retryDelay(retryAfter, now); explicit > 0 {
				delay = explicit
			} else if row.Failures < p.CircuitFailures {
				delay = 0
			}
		}
		until := now.Add(delay)
		if delay > 0 && (row.OpenUntil == nil || row.OpenUntil.Before(until)) {
			row.OpenUntil = &until
		}
		return tx.Save(&row).Error
	})
}

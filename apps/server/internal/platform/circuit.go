package platform

import (
	"context"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"time"
)

type Circuit struct {
	ConnectionID    string `gorm:"primaryKey"`
	Reason          string
	Failures        int
	WindowStartedAt time.Time
	OpenUntil       *time.Time
}

func (Circuit) TableName() string { return "provider_circuits" }
func CheckCircuit(tx *gorm.DB, connection string, p RequestPolicy) error {
	if p.CircuitFailures == 0 {
		return nil
	}
	var rows []Circuit
	if e := tx.Where("connection_id = ?", connection).Find(&rows).Error; e != nil {
		return e
	}
	if len(rows) > 0 && rows[0].OpenUntil != nil && rows[0].OpenUntil.After(time.Now()) {
		return ErrCircuit
	}
	return nil
}

// Called for actual upstream requests only. A circuit blocks future requests; it
// never replays a billable POST, changes providers, or prevents polling/archiving.
func RecordCircuit(ctx context.Context, db *gorm.DB, connection string, p RequestPolicy, failed bool) error {
	return recordCircuit(ctx, db, connection, p, failed, "upstream_failures", false)
}
func recordCircuit(ctx context.Context, db *gorm.DB, connection string, p RequestPolicy, failed bool,
	reason string, immediate bool) error {
	if p.CircuitFailures == 0 {
		return nil
	}
	bounded, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	return db.WithContext(bounded).Transaction(func(tx *gorm.DB) error {
		row := Circuit{ConnectionID: connection, WindowStartedAt: time.Now().UTC()}
		if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; e != nil {
			return e
		}
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "connection_id = ?", connection).Error; e != nil {
			return e
		}
		now := time.Now().UTC()
		if row.OpenUntil != nil && row.OpenUntil.After(now) {
			return nil
		}
		if !failed {
			row.Failures = 0
			row.OpenUntil = nil
			row.Reason = ""
		} else {
			if now.Sub(row.WindowStartedAt) >= time.Minute {
				row.Failures = 0
				row.WindowStartedAt = now
			}
			row.Failures++
			if immediate || row.Failures >= p.CircuitFailures {
				row.Reason = reason
				until := now.Add(time.Duration(p.CircuitOpenSeconds) * time.Second)
				row.OpenUntil = &until
			}
		}
		return tx.Save(&row).Error
	})
}

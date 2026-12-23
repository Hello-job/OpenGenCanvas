package credits

import (
	"gorm.io/gorm"
	"time"
)

func (p Product) validLimits() bool {
	if p.Stock < 0 || p.Stock > 1_000_000_000 || p.PerUser < 0 || p.PerUser > 1_000_000_000 {
		return false
	}
	if p.StartsAt != nil && p.EndsAt != nil && !p.EndsAt.After(*p.StartsAt) {
		return false
	}
	switch p.Period {
	case "", "all", "day", "week", "month":
		return true
	}
	return false
}

func (p Product) deadline(now time.Time) time.Time {
	end := now.Add(30 * time.Minute)
	if p.EndsAt != nil && p.EndsAt.Before(end) {
		end = *p.EndsAt
	}
	return end.Truncate(time.Second)
}

func periodStart(now time.Time, period string) time.Time {
	t := now.In(chinaDay)
	day := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, chinaDay)
	switch period {
	case "day":
		return day
	case "week":
		return day.AddDate(0, 0, -(int(day.Weekday())+6)%7)
	case "month":
		return day.AddDate(0, 0, 1-day.Day())
	}
	return time.Time{}
}

// Pending checkouts reserve stock until we know they cannot pay. Refunded
// purchases still count against purchase limits. Limits span personal and team wallets.
func (p Product) available(tx *gorm.DB, actor string, now time.Time) (bool, error) {
	if !p.Enabled || p.StartsAt != nil && now.Before(*p.StartsAt) || !p.deadline(now).After(now) {
		return false, nil
	}
	if p.Stock == 0 && p.PerUser == 0 {
		return true, nil
	}
	q := tx.Model(&CommerceOrder{}).Where("product_id=? AND status<>'closed'", p.ID).
		Where("status<>'pending' OR started_at IS NOT NULL OR expires_at>?", now)
	var n int64
	if p.Stock > 0 {
		if err := q.Session(&gorm.Session{}).Count(&n).Error; err != nil {
			return false, err
		}
		if n >= p.Stock {
			return false, nil
		}
	}
	if p.PerUser > 0 {
		q = q.Where("actor_id=?", actor)
		if start := periodStart(now, p.Period); !start.IsZero() {
			q = q.Where("created_at>=?", start)
		}
		if err := q.Count(&n).Error; err != nil {
			return false, err
		}
		if n >= p.PerUser {
			return false, nil
		}
	}
	return true, nil
}

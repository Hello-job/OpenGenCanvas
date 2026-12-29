package platform

import (
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/scope"
	"time"
)

type Reservation struct {
	ScopeID    string
	TaskID     string `gorm:"primaryKey"`
	UserID     string
	ByteSize   int64
	AssetCount int `gorm:"default:1"`
}

func (Reservation) TableName() string { return "resource_reservations" }
func (r *Reservation) BeforeCreate(tx *gorm.DB) error {
	return scope.DefaultPersonal(tx, r.UserID, &r.ScopeID)
}

type UploadUsage struct {
	UserID   string `gorm:"primaryKey"`
	Day      string `gorm:"primaryKey;type:date"`
	ByteSize int64
}

func (UploadUsage) TableName() string { return "resource_upload_usage" }

type RateLimit struct {
	Key       string `gorm:"primaryKey"`
	Used      int
	ExpiresAt time.Time
}

func (RateLimit) TableName() string { return "platform_rate_limits" }

// All resource creation paths acquire this before canvas/run row locks. The shared
// account lock makes sums, reservations and quota writes atomic across API processes.
func LockUser(tx *gorm.DB, user string) error {
	return tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?, 91))", user).Error
}
func Rate(tx *gorm.DB, user, action string, limit int) error {
	now := time.Now().UTC()
	key := user + ":" + action
	row := RateLimit{Key: key, ExpiresAt: now.Add(time.Minute)}
	if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; e != nil {
		return e
	}
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "key = ?", key).Error; e != nil {
		return e
	}
	if !row.ExpiresAt.After(now) {
		row.Used = 0
		row.ExpiresAt = now.Add(time.Minute)
	}
	if row.Used >= limit {
		return ErrRate
	}
	row.Used++
	return tx.Save(&row).Error
}
func CheckStorage(tx *gorm.DB, user string, p ResourcePolicy, bytes int64, scopeIDs ...string) error {
	scopeID := scope.PersonalID(user)
	if len(scopeIDs) > 0 {
		scopeID = scopeIDs[0]
	}
	if err := scope.LockResources(tx, scopeID); err != nil {
		return err
	}
	var total struct {
		Bytes int64
		Count int64
	}
	for _, table := range []string{"image_assets",
		"video_assets",
		"audio_assets",
		"agent_files",
		"agent_skill_outputs",
		"studio_assets",
		"resource_reservations"} {
		var part struct {
			Bytes int64
			Count int64
		}
		count := "COUNT(*)"
		if table == "resource_reservations" {
			count = "COALESCE(SUM(asset_count),0)"
		}
		q := tx.Table(table).Select("COALESCE(SUM(byte_size),0) AS bytes, " + count + " AS count")
		if (table == "agent_files" || table == "agent_skill_outputs") || table == "studio_assets" {
			if scopeID != scope.PersonalID(user) {
				continue
			}
			q = q.Where("user_id=?", user)
		} else {
			q = q.Where("scope_id=?", scopeID)
		}
		if e := q.Scan(&part).Error; e != nil {
			return e
		}
		total.Bytes += part.Bytes
		total.Count += part.Count
	}
	if (p.StoredFileMB > 0 &&
		total.Bytes+bytes > int64(p.StoredFileMB)*1024*1024) ||
		(p.AssetCount > 0 &&
			total.Count+1 > int64(p.AssetCount)) {
		return ErrQuota
	}
	return nil
}
func Upload(tx *gorm.DB, user string, p Policy, bytes int64, scopeIDs ...string) error {
	if bytes > int64(p.Resource.UploadImageMB)*1024*1024 {
		return ErrQuota
	}
	return UploadMedia(tx, user, p, bytes, scopeIDs...)
}

// UploadMedia applies the shared rate, daily and stored-resource limits. The caller
// validates the kind-specific file bound (video 256 MiB, MP3/WAV 32 MiB); the image
// upload setting continues to apply only to images.
func UploadMedia(tx *gorm.DB, user string, p Policy, bytes int64, scopeIDs ...string) error {
	if e := Rate(tx, user, "upload", p.Request.UploadPerMinute); e != nil {
		return e
	}
	if e := CheckStorage(tx, user, p.Resource, bytes, scopeIDs...); e != nil {
		return e
	}
	row := UploadUsage{UserID: user, Day: time.Now().UTC().Format("2006-01-02")}
	if e := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; e != nil {
		return e
	}
	if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row,
		"user_id = ? AND day = ?",
		user,
		row.Day).Error; e != nil {
		return e
	}
	if p.Resource.DailyUploadMB > 0 && row.ByteSize+bytes > int64(p.Resource.DailyUploadMB)*1024*1024 {
		return ErrQuota
	}
	row.ByteSize += bytes
	return tx.Save(&row).Error
}
func Reserve(tx *gorm.DB, user, task string, p ResourcePolicy, video bool) error {
	return ReserveOutputs(tx, user, task, p, video, 1)
}
func ReserveOutputs(tx *gorm.DB, user, task string, p ResourcePolicy, video bool, count int, scopeIDs ...string) error {
	if count < 1 || count > 17 {
		return ErrQuota
	}
	bytes := int64(p.GeneratedImageMB) * 1024 * 1024
	if video {
		bytes = int64(p.GeneratedVideoMB) * 1024 * 1024
	}
	return ReserveSizedOutputs(tx, user, task, p, bytes, count, scopeIDs...)
}
func ReserveSizedOutputs(tx *gorm.DB, user, task string, p ResourcePolicy, bytes int64, count int, scopeIDs ...string) error {
	scopeID := scope.PersonalID(user)
	if len(scopeIDs) > 0 {
		scopeID = scopeIDs[0]
	}
	if count < 1 || count > 17 || bytes < 1 {
		return ErrQuota
	}
	if e := CheckStorage(tx, user, p, bytes*int64(count), scopeID); e != nil {
		return e
	}
	if p.AssetCount > 0 {
		// CheckStorage accounts for one addition. Reserve the remaining output slots atomically.
		var assets int64
		for _, table := range []string{"image_assets",
			"video_assets",
			"audio_assets",
			"agent_files",
			"agent_skill_outputs"} {
			var n int64
			q := tx.Table(table)
			if table == "agent_files" || table == "agent_skill_outputs" {
				if scopeID != scope.PersonalID(user) {
					continue
				}
				q = q.Where("user_id=?", user)
			} else {
				q = q.Where("scope_id=?", scopeID)
			}
			if err := q.Count(&n).Error; err != nil {
				return err
			}
			assets += n
		}
		var reserved int64
		if err := tx.Model(&Reservation{}).Select("COALESCE(SUM(asset_count),0)").Where("scope_id=?",
			scopeID).Scan(&reserved).Error; err != nil {
			return err
		}
		if assets+reserved+int64(count) > int64(p.AssetCount) {
			return ErrQuota
		}
	}
	return tx.Create(&Reservation{ScopeID: scopeID,
		TaskID:     task,
		UserID:     user,
		ByteSize:   bytes * int64(count),
		AssetCount: count}).Error
}
func Release(tx *gorm.DB, task string) error {
	return tx.Where("task_id = ?", task).Delete(&Reservation{}).Error
}
func CreateCanvas(tx *gorm.DB, user string, p Policy, scopeIDs ...string) error {
	scopeID := scope.PersonalID(user)
	if len(scopeIDs) > 0 {
		scopeID = scopeIDs[0]
	}
	if e := Rate(tx, user, "canvas-create", p.Request.CanvasCreatePerMinute); e != nil {
		return e
	}
	if p.Resource.CanvasCount > 0 {
		var n int64
		if e := tx.Table("canvases").Where("scope_id = ?", scopeID).Count(&n).Error; e != nil {
			return e
		}
		if n >= int64(p.Resource.CanvasCount) {
			return ErrQuota
		}
	}
	return nil
}

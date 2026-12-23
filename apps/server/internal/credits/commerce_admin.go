package credits

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type CodeBatch struct {
	ID        string    `json:"id"`
	Count     int       `json:"count"`
	Used      int       `json:"used"`
	Disabled  int       `json:"disabled"`
	Available int       `json:"available"`
	CreatedAt time.Time `json:"createdAt"`
}

func (s *Service) Batches(ctx context.Context, actor string, offset int) ([]CodeBatch, error) {
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return nil, err
	}
	rows := []CodeBatch{}
	err := tx.Model(&CommerceCode{}).Select(`
 batch_id AS id,count(*) AS count,count(operation_id) AS used,count(disabled_by) AS disabled,
 count(*) FILTER (WHERE operation_id IS NULL AND disabled_by IS NULL AND
 (expires_at IS NULL OR expires_at>now())) AS available,min(created_at) AS created_at`).
		Group("batch_id").Order("min(created_at) DESC,batch_id").Offset(offset).Limit(20).Scan(&rows).Error
	return rows, err
}
func (s *Service) DisableBatch(ctx context.Context, actor, id string) error {
	if !validID(id) {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		res := tx.Model(&CommerceCode{}).Where("batch_id=? AND disabled_by IS NULL AND operation_id IS NULL", id).
			Where("expires_at IS NULL OR expires_at>now()").Update("disabled_by", actor)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return ErrConflict
		}
		return nil
	})
}

type CommerceReview struct {
	ID        string    `json:"id"`
	ReportID  string    `json:"reportId"`
	Item      int       `json:"item"`
	ActorID   string    `json:"actorId"`
	Evidence  string    `json:"evidence"`
	CreatedAt time.Time `json:"createdAt"`
}
type ReportNote struct {
	RequestID string `json:"requestId"`
	Item      *int   `json:"item"`
	Evidence  string `json:"evidence"`
}

func (s *Service) NoteReport(ctx context.Context, actor, id string, in ReportNote) error {
	note := strings.TrimSpace(in.Evidence)
	if !validID(id) || !validID(in.RequestID) || in.Item == nil || *in.Item < 0 || note == "" ||
		utf8.RuneCountInString(note) > 200 || strings.ContainsAny(note, "\x00\r\n") {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		var r CommerceReport
		err := tx.Where("id=?", id).Take(&r).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrInvalid
		}
		if err != nil {
			return err
		}
		if *in.Item >= len(r.Differences) {
			return ErrInvalid
		}
		n := CommerceReview{ID: in.RequestID, ReportID: id, Item: *in.Item, ActorID: actor, Evidence: note}
		res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&n)
		if res.Error != nil || res.RowsAffected == 1 {
			return res.Error
		}
		var old CommerceReview
		if err = tx.Where("id=?", n.ID).Take(&old).Error; err != nil {
			return err
		}
		if old.ActorID != actor || old.ReportID != id || old.Item != n.Item || old.Evidence != note {
			return ErrConflict
		}
		return nil
	})
}
func attachReportNotes(tx *gorm.DB, rows []CommerceReport) error {
	if len(rows) == 0 {
		return nil
	}
	byID := map[string]*CommerceReport{}
	ids := make([]string, 0, len(rows))
	for i := range rows {
		byID[rows[i].ID] = &rows[i]
		ids = append(ids, rows[i].ID)
	}
	var notes []CommerceReview
	if err := tx.Where("report_id IN ?", ids).Order("created_at,id").Find(&notes).Error; err != nil {
		return err
	}
	for _, n := range notes {
		r := byID[n.ReportID]
		r.Notes = append(r.Notes, n)
	}
	return nil
}

// Package storefront owns OpenGenCanvas publication. A working gateway endpoint grants
// no right to use it through a business application.
package storefront

import (
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type Listing struct {
	ModelID   string    `json:"modelId" gorm:"primaryKey"`
	Version   int64     `json:"version"`
	Enabled   bool      `json:"enabled"`
	UpdatedBy string    `json:"-"`
	UpdatedAt time.Time `json:"-"`
}

func (Listing) TableName() string { return "retail_listings" }

func All(tx *gorm.DB) (map[string]Listing, error) {
	var rows []Listing
	if err := tx.Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make(map[string]Listing, len(rows))
	for _, r := range rows {
		out[r.ModelID] = r
	}
	return out, nil
}

// Join only on an endpoint with a current price pointer. The capability
// revision is checked against the effective protocol by the catalog.
const activeJoin = " JOIN retail_listings l ON l.model_id=m.id AND l.enabled " +
	" JOIN model_price_books b ON b.model_id=m.id " +
	" JOIN model_price_revisions p ON p.id=b.revision_id AND p.model_id=m.id "

func ActiveRevision(tx *gorm.DB, id string) (string, error) {
	var revision string
	err := tx.Table("published_models m").Joins(activeJoin).
		Select("p.template_revision").Where("m.id=?", id).Scan(&revision).Error
	return revision, err
}

// The caller holds the directory and endpoint locks in the price transaction.
func Change(tx *gorm.DB, actor, id string, version int64, enabled bool) (bool, error) {
	row := Listing{ModelID: id, Version: version + 1, Enabled: enabled, UpdatedBy: actor}
	if version == 0 {
		if !enabled {
			return false, nil
		}
		res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
		return res.RowsAffected == 1, res.Error
	}
	res := tx.Model(&Listing{}).Where("model_id=? AND version=?", id, version).
		Select("version", "enabled", "updated_by", "updated_at").Updates(&row)
	return res.RowsAffected == 1, res.Error
}

package access

import (
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/auth"
)

func Admin(tx *gorm.DB, actor string) error {
	var u struct{ ID string }
	if e := tx.Table("users").
		Clauses(
			clause.Locking{Strength: "SHARE"},
		).Where("id=? AND role='admin' AND NOT disabled", actor).
		Take(&u).Error; e != nil {
		if errors.Is(e, gorm.ErrRecordNotFound) {
			return auth.ErrForbidden
		}
		return e
	}
	return nil
}

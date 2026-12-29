package agent

import (
	"context"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/credits"
)

type RunBudgetPreference struct {
	RunLimit string `json:"runLimit"`
}

func readRunBudgetPreference(db *gorm.DB, user string) (RunBudgetPreference, error) {
	raw, err := credits.ReadRunLimitTx(db, user)
	return RunBudgetPreference{RunLimit: raw}, lookup(err)
}

func (s *Service) RunBudgetPreference(ctx context.Context, user string) (RunBudgetPreference, error) {
	return readRunBudgetPreference(s.DB.ORM.WithContext(ctx), user)
}

func (s *Service) SaveRunBudgetPreference(ctx context.Context, user, raw string) (RunBudgetPreference, error) {
	limit, err := credits.ParseRunLimit(raw)
	if err != nil {
		return RunBudgetPreference{}, ErrInvalid
	}
	result := s.DB.ORM.WithContext(ctx).Table("users").Where("id = ? AND NOT disabled", user).
		Update("agent_run_limit", limit)
	if result.Error != nil {
		return RunBudgetPreference{}, result.Error
	}
	if result.RowsAffected == 0 {
		return RunBudgetPreference{}, ErrNotFound
	}
	return RunBudgetPreference{RunLimit: raw}, nil
}

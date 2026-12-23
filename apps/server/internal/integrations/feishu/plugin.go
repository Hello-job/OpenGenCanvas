package feishu

import (
	"context"
	"errors"
	"slices"

	"gorm.io/gorm"
)

type grantKey struct{}
type boundGrant struct {
	Generation   int64
	Capabilities []string
}

// BindAgentGrant constrains provider access to the run's immutable authorization scope.
func BindAgentGrant(ctx context.Context, generation int64, capabilities []string) context.Context {
	return context.WithValue(ctx, grantKey{}, boundGrant{generation, slices.Clone(capabilities)})
}

func checkBoundGrant(ctx context.Context, row connection, capabilities []string) error {
	bound, ok := ctx.Value(grantKey{}).(boundGrant)
	if !ok {
		return nil
	}
	if row.GrantGeneration != bound.Generation {
		return ErrConflict
	}
	for _, capability := range capabilities {
		if !slices.Contains(bound.Capabilities, capability) {
			return ErrCapability
		}
	}
	return nil
}

// AgentGrant reads local authorization state only, using the caller's database transaction.
func (s *Service) AgentGrant(tx *gorm.DB, user string) (Status, int64, error) {
	local := *s
	local.db = tx
	state, err := local.Status(tx.Statement.Context, user)
	if err != nil {
		return state, 0, err
	}
	var row connection
	err = tx.Select("grant_generation").Where("user_id = ?", user).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return state, 0, nil
	}
	return state, row.GrantGeneration, err
}

// TestConnection checks identity without reading user documents or executing business tools.
func (s *Service) TestConnection(ctx context.Context, user string) error {
	if err := s.agentAccount(ctx, user); err != nil {
		return err
	}
	row, token, err := s.access(ctx, user)
	if err != nil {
		return err
	}
	_, identity, err := s.identity(ctx, token.AccessToken)
	if err != nil {
		return err
	}
	if identity != row.OpenID {
		return ErrAccount
	}
	return s.checkAgentGrant(ctx, row)
}

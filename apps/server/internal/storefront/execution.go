package storefront

import (
	"context"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/sales"
)

// The gateway prepares one wire target. Only the storefront can attach
// alternatives, grant a direct sale or choose a price owner.
type Execution struct {
	models.MediaTarget
	Route        RouteSelection
	Alternatives []Execution
}
type ChatExecution struct {
	models.ChatTarget
	Route        RouteSelection
	Alternatives []ChatExecution
}

func (s *Service) admit(ctx context.Context, connection, id, revision string, direct bool) error {
	group, err := sales.Current(ctx, s.DB)
	if err != nil {
		return err
	}
	if !group.Allows(connection) {
		return models.ErrNotFound
	}
	if !direct || models.TrialBinding(ctx, id) {
		return nil
	}
	active, err := ActiveRevision(s.DB.WithContext(ctx), id)
	if err != nil {
		return err
	}
	if active == "" {
		return models.ErrNotFound
	}
	if active != revision {
		return models.ErrConflict
	}
	return nil
}
func (s *Service) mediaOrder(ctx context.Context, id, revision string,
	params map[string]any, avatar, direct bool) (Execution, error) {
	target, err := s.Directory.PrepareMedia(ctx, id, revision, params, avatar)
	if err != nil {
		return Execution{}, err
	}
	if err = s.admit(ctx, target.ConnectionID, id, revision, direct); err != nil {
		return Execution{}, err
	}
	return Execution{MediaTarget: target}, nil
}
func (s *Service) chatOrder(ctx context.Context, id, revision string, direct bool) (ChatExecution, error) {
	target, err := s.Directory.PrepareChat(ctx, id, revision)
	if err != nil {
		return ChatExecution{}, err
	}
	if err = s.admit(ctx, target.ConnectionID, id, revision, direct); err != nil {
		return ChatExecution{}, err
	}
	return ChatExecution{ChatTarget: target}, nil
}

// ResolveExecution validates the published definition at submission time, not against client claims.
func (s *Service) ResolveExecution(ctx context.Context, id, revision string,
	parameters map[string]any) (Execution, error) {
	return s.resolveExecution(ctx, id, revision, parameters, false)
}

func (s *Service) ResolveDigitalHumanExecution(
	ctx context.Context, id, revision string, parameters map[string]any,
) (Execution, error) {
	return s.resolveExecution(ctx, id, revision, parameters, true)
}

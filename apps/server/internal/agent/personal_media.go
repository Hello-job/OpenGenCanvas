package agent

import (
	"context"
	"opengencanvas.local/server/internal/generation"
	"opengencanvas.local/server/internal/scope"
)

func (s *Service) personalImage(ctx context.Context, user, id string) (generation.Asset, error) {
	a, err := s.Media.Asset(ctx, user, id)
	if err != nil {
		return a, err
	}
	if a.ScopeID != scope.PersonalID(user) {
		return generation.Asset{}, scope.ErrFeatureUnavailable
	}
	return a, nil
}
func (s *Service) personalVideo(ctx context.Context, user, id string) (generation.Asset, error) {
	a, err := s.Media.VideoAsset(ctx, user, id)
	if err != nil {
		return a, err
	}
	if a.ScopeID != scope.PersonalID(user) {
		return generation.Asset{}, scope.ErrFeatureUnavailable
	}
	return a, nil
}

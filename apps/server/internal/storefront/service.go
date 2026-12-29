package storefront

import (
	"context"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/platform"
	"opengencanvas.local/server/internal/sales"
)

// Service owns OpenGenCanvas's products and admission policy. Its Directory has no
// dependency on OpenGenCanvas listings, account groups, price books or orders.
type Service struct{ *models.Directory }

func New(db *gorm.DB, key string) (*Service, error) {
	dir, err := models.New(db, key)
	if err != nil {
		return nil, err
	}
	return &Service{Directory: dir}, nil
}
func (s *Service) WithDB(db *gorm.DB) *Service { return &Service{Directory: s.Directory.WithDB(db)} }
func (s *Service) WithChatResources(r platform.ResourcePolicy) *Service {
	return &Service{Directory: s.Directory.WithChatResources(r)}
}
func (s *Service) forChatRequest(ctx context.Context) (*Service, error) {
	dir, err := s.Directory.ForChatRequest(ctx)
	if err != nil {
		return nil, err
	}
	return &Service{Directory: dir}, nil
}

func (s *Service) AuthorizeTrial(tx *gorm.DB, actor, id string, version,
	connectionVersion int64) (context.Context, models.PricingDefinition, error) {
	return s.Directory.AuthorizeTrial(tx.WithContext(sales.WithActor(tx.Statement.Context,
		actor)), actor, id, version, connectionVersion)
}
func (s *Service) NewDraftTrial(tx *gorm.DB, actor string, in models.ModelInput,
	version int64) (context.Context, models.PricingDefinition, error) {
	return s.Directory.NewDraftTrial(tx.WithContext(sales.WithActor(tx.Statement.Context, actor)), actor, in, version)
}

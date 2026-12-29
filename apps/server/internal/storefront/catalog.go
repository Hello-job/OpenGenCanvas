package storefront

import (
	"context"

	"opengencanvas.local/server/internal/models"
)

// AgentMediaCatalog exposes the same reviewed models; input-dependent models remain selectable
// on canvas, but an agent's text-only generation cannot satisfy their required references.
func (s *Service) AgentMediaCatalog(ctx context.Context) ([]models.PublicModel, error) {
	rows, e := s.Public(ctx)
	if e != nil {
		return nil, e
	}
	for i := range rows {
		if rows[i].MinImages > 0 || rows[i].MinVideos > 0 {
			rows[i].CanGenerate = false
		}
	}
	return rows, nil
}

func (s *Service) Public(ctx context.Context) ([]models.PublicModel, error) {
	return s.publicModels(ctx, false)
}

func (s *Service) DigitalHumanModels(ctx context.Context) ([]models.PublicModel, error) {
	return s.publicModels(ctx, true)
}

func (s *Service) PublicChat(ctx context.Context) ([]models.ChatModel, error) {
	return s.publicChat(ctx, "", "inference")
}

func (s *Service) MemoryExtractionModels(ctx context.Context) ([]models.ChatModel, error) {
	return s.publicChat(ctx, "", "memory_extraction")
}

// Ordinary Agent runs use enabled Chat Completions models from any configured channel.
func (s *Service) PublicAgentChat(ctx context.Context) ([]models.ChatModel, error) {
	return s.publicChat(ctx, "agent", "inference")
}

func (s *Service) PublicScriptChat(ctx context.Context) ([]models.ChatModel, error) {
	return s.publicChat(ctx, "script", "inference")
}

func (s *Service) VerifyListing(ctx context.Context, d models.PricingDefinition) error {
	c, err := s.routeCatalog(ctx, d.ID)
	if err != nil {
		return err
	}
	m := directProduct(d.PublicModel)
	m.Enabled = true
	// A standalone channel may be sold solely for an internal operation. Only
	// expose it to the corresponding picker, never as a generic chat endpoint.
	if d.Kind == "chat" {
		for _, action := range []string{"inference", "compaction", "memory_extraction"} {
			if routeExclusion(m.Routes[0], d, c.prices[d.ID], d.Revision, models.RouteIntent{Action: action}) == "" {
				return nil
			}
		}
	}
	return m.verifyPublication(c)
}

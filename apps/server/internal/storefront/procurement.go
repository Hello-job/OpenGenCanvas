package storefront

import (
	"context"

	"opengencanvas.local/server/internal/models"
)

// A draft unified sale can be evaluated before its first price is published.
// Exclude channel-priced routes, incompatible inputs and blocked channels.
func (s *Service) ProcurementCandidates(ctx context.Context, id, revision string,
	in models.RouteIntent,
) ([]RouteSelection, error) {
	m, c, err := s.logical(ctx, id)
	if err != nil {
		return nil, err
	}
	if m.Model.Revision != revision {
		return nil, models.ErrConflict
	}
	if m.Model.Kind == "chat" && len(in.Parameters) == 0 {
		in.Parameters = nil
	}
	if !m.Model.SupportsSelection(in.Parameters, in.Images, in.Videos) {
		return nil, nil
	}
	var out []RouteSelection
	for _, r := range m.Routes {
		d := c.channels[r.ChannelModelID].ForParameters(in.Parameters)
		owner, _ := m.priceOwner(d)
		if owner != id || routeMismatch(r, d, in) != "" || !c.healthy(d) {
			continue
		}
		out = append(out, RouteSelection{ChannelModelID: d.ID, ChannelRevision: d.Revision,
			ChannelName: d.ConnectionName, UpstreamModel: d.UpstreamModel,
			ProcurementID: c.procurement[d.ID]})
	}
	return out, nil
}

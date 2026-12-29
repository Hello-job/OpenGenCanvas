package agent

import (
	"context"

	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/models"
)

type ProviderLogReview struct {
	ID     string `json:"id"`
	Status string `json:"status"`
}

// ReviewProviderLogs is called from the authenticated administrator route.
// A manual lookup uses the same claim and only queries the frozen original route.
func (s *Service) ReviewProviderLogs(ctx context.Context, ids []string) ([]ProviderLogReview, error) {
	if len(ids) == 0 || len(ids) > 20 {
		return nil, credits.ErrInvalid
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if !validID(id) || seen[id] {
			return nil, credits.ErrInvalid
		}
		seen[id] = true
	}
	db := s.DB.ORM.WithContext(ctx)
	out := make([]ProviderLogReview, 0, len(ids))
	for _, id := range ids {
		gateway, err := s.Media.ReviewGatewayMediaReceipt(ctx, id)
		if err != nil {
			out = append(out, ProviderLogReview{ID: id, Status: "unavailable"})
			continue
		}
		if gateway != "" {
			out = append(out, ProviderLogReview{ID: id, Status: gateway})
			continue
		}
		var a models.RouteAttempt
		r := providerLogCandidates(db).Where("c.id=?", id).Limit(1).Find(&a)
		status := "unavailable"
		switch {
		case r.Error != nil:
			return nil, r.Error
		case r.RowsAffected == 1:
			value, err := s.refreshProviderLog(ctx, a)
			if err == nil {
				status = value
			}
		}
		out = append(out, ProviderLogReview{ID: id, Status: status})
	}
	return out, nil
}

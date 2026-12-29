package credits

import (
	"context"
	"errors"
	"slices"
	"strings"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/storefront"
)

// ListingChange contains references to reviewed gateway revisions, never a
// provider configuration, credential or editable purchase tariff.
type ListingChange struct {
	ModelID           string  `json:"modelId"`
	ChannelVersion    int64   `json:"channelVersion"`
	ConnectionVersion int64   `json:"connectionVersion"`
	TemplateRevision  string  `json:"templateRevision"`
	ListingVersion    int64   `json:"listingVersion"`
	PriceVersion      int64   `json:"priceVersion"`
	CostVersion       int64   `json:"costVersion"`
	PolicyVersion     int64   `json:"policyVersion"`
	Strategy          string  `json:"strategy"`
	Markup            *string `json:"markup,omitempty"`
	Rules             []Rule  `json:"rules,omitempty"`
}
type ListingBatch struct {
	Items []ListingChange `json:"items"`
}
type ListingResult struct {
	ModelID string `json:"modelId"`
	Listed  bool   `json:"listed"`
	Version int64  `json:"version"`
	Rules   []Rule `json:"rules,omitempty"`
}

var discardListings = errors.New("discard retail preview")

// Review and commit follow identical locking, pricing and coverage checks.
// A batch is all-or-nothing. No upstream I/O or changes to customer balances.
func (s *Service) ChangeListings(
	ctx context.Context,
	actor string,
	in ListingBatch,
	preview bool,
) ([]ListingResult, error) {
	if len(in.Items) == 0 || len(in.Items) > 100 {
		return nil, ErrInvalid
	}
	slices.SortFunc(in.Items, func(a, b ListingChange) int { return strings.Compare(a.ModelID, b.ModelID) })
	out := make([]ListingResult, 0, len(in.Items))
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		directory := s.Models.WithDB(tx)
		if err := directory.LockCatalog(); err != nil {
			return err
		}
		for i, item := range in.Items {
			if !validID(item.ModelID) || item.ListingVersion < 0 || i > 0 && item.ModelID == in.Items[i-1].ModelID {
				return ErrInvalid
			}
			result, err := item.apply(ctx, tx, directory, actor)
			if err != nil {
				return err
			}
			out = append(out, result)
		}
		if preview {
			return discardListings
		}
		return nil
	})
	if err != nil && err != discardListings {
		return nil, err
	}
	return out, nil
}
func (in ListingChange) apply(ctx context.Context, tx *gorm.DB, directory *storefront.Service,
	actor string) (ListingResult, error) {
	out := ListingResult{ModelID: in.ModelID, Listed: in.Strategy != "withdraw", Version: in.ListingVersion + 1}
	if out.Listed {
		d, err := directory.LockEndpoint(ctx, in.ModelID)
		if err != nil {
			return out, err
		}
		if !d.CanGenerate || d.Revision != in.TemplateRevision || d.ChannelVersion != in.ChannelVersion ||
			d.ConnectionVersion != in.ConnectionVersion {
			return out, ErrConflict
		}
		out.Rules, err = in.retailRules(tx, d, actor)
		if err != nil {
			return out, err
		}
		if err := directory.VerifyListing(ctx, d); err != nil {
			return out, err
		}
	} else if in.Rules != nil || in.Markup != nil {
		return out, ErrInvalid
	}
	ok, err := storefront.Change(tx, actor, in.ModelID, in.ListingVersion, out.Listed)
	if err != nil {
		return out, err
	}
	if !ok {
		return out, ErrConflict
	}
	return out, nil
}

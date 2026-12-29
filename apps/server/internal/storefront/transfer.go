package storefront

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/models"
)

type TransferInput struct {
	CopyPricing bool                 `json:"copyPricing,omitempty"`
	Bundle      models.ChannelBundle `json:"bundle"`
	APIKey      string               `json:"apiKey"`
	Preview     string               `json:"preview"`
	SourceID    string               `json:"sourceId"`
	SourceHash  string               `json:"sourceHash"`
}
type PricingCopy struct {
	Sales       int `json:"sales"`
	Procurement int `json:"procurement"`
	Drafts      int `json:"drafts"`
	Skipped     int `json:"skipped"`
}

type CopyPricingFunc func(tx *gorm.DB, source, created string, targets []string) (PricingCopy, string, error)

type TransferPlan struct {
	Pricing   *PricingCopy `json:"pricing,omitempty"`
	Preview   string       `json:"preview"`
	CreatedID string       `json:"createdId,omitempty"`
	Existing  []string     `json:"existing"`
	Added     []string     `json:"added"`
}

var errPreview = errors.New("channel_transfer_preview")

func (s *Service) TransferChannel(ctx context.Context, in TransferInput,
	copyPricing CopyPricingFunc) (TransferPlan, error) {
	out := TransferPlan{Existing: []string{}, Added: []string{}}
	b := in.Bundle
	if err := b.Validate(); err != nil {
		return out, err
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := models.LockCatalogTx(tx); err != nil {
			return err
		}
		svc := s.WithDB(tx)
		if err := svc.checkTransferSource(ctx, in); err != nil {
			return err
		}
		if err := tx.Model(&models.Connection{}).Where("name=? OR base_url=?", strings.TrimSpace(b.Name), b.BaseURL).
			Order("name,id").Pluck("name", &out.Existing).Error; err != nil {
			return err
		}
		return svc.createTransfer(ctx, in, copyPricing, &out)
	})
	if errors.Is(err, errPreview) {
		return out, nil
	}
	return out, err
}

func (s *Service) checkTransferSource(ctx context.Context, in TransferInput) error {
	if in.SourceID == "" {
		return nil
	}
	source, err := s.ExportChannel(ctx, in.SourceID)
	if err != nil {
		return err
	}
	if source.Hash() != in.SourceHash {
		return models.ErrConflict
	}
	if in.CopyPricing && (source.Provider != in.Bundle.Provider || source.NewAPIReceipts != in.Bundle.NewAPIReceipts ||
		models.Fingerprint(source.Models) != models.Fingerprint(in.Bundle.Models)) {
		return models.ErrInvalid
	}
	return nil
}

func (svc *Service) copyBindings(ctx context.Context, b models.ChannelBundle, c models.Connection,
	out *TransferPlan) ([]string, error) {
	targets := make([]string, 0, len(b.Models))
	for _, r := range b.Models {
		input := r.DisabledInput(c.ID)
		row, err := svc.SaveTransferModel(ctx, "", input, r)
		if err != nil {
			return nil, err
		}
		targets = append(targets, row.ID)
		out.Added = append(out.Added, row.Name)
	}

	return targets, nil
}

func (svc *Service) createTransfer(ctx context.Context, in TransferInput,
	copyPricing CopyPricingFunc, out *TransferPlan) error {
	b := in.Bundle
	if in.CopyPricing && (in.SourceID == "" || copyPricing == nil) {
		return models.ErrInvalid
	}
	key := in.APIKey
	if in.Preview == "" {
		key = "rollback-only"
	}
	disabled := false
	c, err := svc.SaveConnection(ctx, "", models.ConnectionInput{Name: b.Name, Provider: b.Provider, BaseURL: b.BaseURL,
		APIKey: key, Enabled: &disabled, NewAPIReceipts: &b.NewAPIReceipts, RequestTimeoutSeconds: &b.Timeout,
		ConcurrencyLimit: &b.Concurrency})
	if err != nil {
		return err
	}
	if b.SortOrder != nil {
		if err := svc.SetTransferOrder(ctx, c.ID, *b.SortOrder); err != nil {
			return err
		}
	}
	targets, err := svc.copyBindings(ctx, b, c, out)
	if err != nil {
		return err
	}
	var stamp string
	if in.CopyPricing {
		var counts PricingCopy
		counts, stamp, err = copyPricing(svc.DB, in.SourceID, c.ID, targets)
		if err != nil {
			return err
		}
		out.Pricing = &counts
	}
	out.Preview = models.Fingerprint([]any{b, out.Existing, in.SourceID, in.SourceHash, in.CopyPricing, stamp})
	if in.Preview != "" && in.Preview != out.Preview {
		return models.ErrConflict
	}
	if in.Preview == "" {
		return errPreview
	}
	out.CreatedID = c.ID
	return nil
}

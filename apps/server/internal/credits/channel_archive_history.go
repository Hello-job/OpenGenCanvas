package credits

import (
	"context"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storefront"
)

// Store only the allowlisted binding and immutable local price IDs. Neither the
// portable file nor the connection (including its credentials) is journaled.
type archiveUndo struct {
	BeforeOrder                                                       *int `json:",omitempty"`
	Previous, Imported                                                ArchiveVersions
	Connection, Channel, Model, Name, Revision, SaleID, CostID, Stamp string
	NewChannel, Enabled, Managed                                      bool
	Before                                                            *models.TransferModel
}

type archiveBatch struct {
	ID, ActorID, RestoredBy string
	Changes                 []archiveUndo `gorm:"serializer:json;type:jsonb"`
	CreatedAt               time.Time
	RestoredAt              *time.Time
}

func (archiveBatch) TableName() string { return "channel_archive_batches" }

type ArchiveHistory struct {
	ID         string          `json:"id"`
	ActorID    string          `json:"actorId"`
	CreatedAt  time.Time       `json:"createdAt"`
	RestoredAt *time.Time      `json:"restoredAt,omitempty"`
	RestoredBy string          `json:"restoredBy,omitempty"`
	Models     []ArchiveImpact `json:"models"`
}
type ArchiveVersions struct {
	Model int64 `json:"model"`
	Sale  int64 `json:"sale"`
	Cost  int64 `json:"cost"`
}

func archiveVersions(s copySource) ArchiveVersions {
	return ArchiveVersions{Model: s.ModelVersion, Sale: s.BookVersion, Cost: s.Cost.Version}
}

type ArchiveImpact struct {
	Previous   ArchiveVersions `json:"previous"`
	Imported   ArchiveVersions `json:"imported"`
	ModelID    string          `json:"modelId"`
	ChannelID  string          `json:"channelId"`
	Channel    string          `json:"channel"`
	Name       string          `json:"name"`
	Archive    bool            `json:"archive"`
	Enable     bool            `json:"enable"`
	NewChannel bool            `json:"newChannel"`
}

func (b archiveBatch) view() ArchiveHistory {
	v := ArchiveHistory{ID: b.ID, ActorID: b.ActorID, CreatedAt: b.CreatedAt,
		RestoredBy: b.RestoredBy, RestoredAt: b.RestoredAt}
	for _, r := range b.Changes {
		v.Models = append(v.Models, ArchiveImpact{Previous: r.Previous, Imported: r.Imported,
			ModelID: r.Model, ChannelID: r.Connection, Channel: r.Channel, Name: r.Name, Archive: r.Before == nil,
			Enable: r.Enabled, NewChannel: r.NewChannel})
	}
	return v
}
func ListArchives(ctx context.Context, s *storefront.Service, actor, before string) ([]ArchiveHistory, error) {
	tx := s.DB.WithContext(ctx)
	if err := admin(tx, actor); err != nil {
		return nil, err
	}
	q := tx
	if before != "" {
		if !validID(before) {
			return nil, models.ErrInvalid
		}
		q = tx.Where("(created_at,id)<(SELECT created_at,id FROM channel_archive_batches WHERE id=?)", before)
	}
	var rows []archiveBatch
	if err := q.Order("created_at DESC,id DESC").Limit(20).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]ArchiveHistory, 0, len(rows))
	for _, r := range rows {
		out = append(out, r.view())
	}
	return out, nil
}

func (j *archiveJob) record(id string) error {
	for i := range j.changes {
		r := &j.changes[i]
		stamp, channel, err := archiveStamp(j.s, r)
		if err != nil {
			return err
		}
		r.Stamp, r.Channel = stamp, channel
	}
	batch := archiveBatch{ID: id, ActorID: j.actor, Changes: j.changes}
	result := j.s.DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&batch)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return models.ErrConflict
	}
	return nil
}

// Caller holds the catalog lock. Lock the binding before checking both ledgers.
// Reject later edits to this binding or dependent publications, even when a
// subsequent edit put their displayed values back.
func archiveStamp(s *storefront.Service, r *archiveUndo) (string, string, error) {
	tx := s.DB
	var c models.Connection
	if r.Model == "" || r.BeforeOrder != nil {
		if err := tx.Select("name,version,sort_order").First(&c, "id=?", r.Connection).Error; err != nil {
			return "", "", err
		}
	}
	if r.Model == "" && r.BeforeOrder != nil {
		return digest([]any{c.Version, c.SortOrder}), c.Name, nil
	}
	if r.Model == "" {
		return digest(c.Version), c.Name, nil
	}
	var m models.Published
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id=? AND connection_id=? AND archived_at IS NULL", r.Model, r.Connection).Take(&m).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", "", models.ErrConflict
	}
	if err != nil {
		return "", "", err
	}
	d, err := definition(tx, s, r.Model)
	if err != nil {
		return "", "", err
	}
	state, err := readCopySource(tx, d)
	if err != nil {
		return "", "", err
	}
	r.Imported = archiveVersions(state)
	var links []struct {
		ID      string
		Version int64
	}
	err = tx.Table("logical_model_routes l").Select("p.id,p.version").
		Joins("JOIN published_models p ON p.id=l.model_id AND p.version=l.version").
		Where("l.channel_model_id=? AND p.archived_at IS NULL", r.Model).Order("p.id").Scan(&links).Error
	if err != nil {
		return "", "", err
	}
	if r.BeforeOrder != nil {
		return digest([]any{state, links, c.Version, c.SortOrder}), d.ConnectionName, nil
	}
	return digest([]any{state, links}), d.ConnectionName, nil
}

func RestoreArchive(ctx context.Context, s *storefront.Service, actor, id string) (ArchiveHistory, error) {
	var b archiveBatch
	if !validID(id) {
		return b.view(), models.ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id=?", id).Take(&b).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return models.ErrNotFound
		}
		if err != nil {
			return err
		}
		if b.RestoredAt != nil {
			return models.ErrConflict
		}
		directory := s.WithDB(tx)
		if err := b.check(ctx, directory); err != nil {
			return err
		}
		for _, r := range b.Changes {
			if err := r.restore(ctx, directory, actor); err != nil {
				return err
			}
		}
		now := time.Now().UTC()
		b.RestoredBy, b.RestoredAt = actor, &now
		return tx.Model(&b).Updates(map[string]any{"restored_by": actor, "restored_at": now}).Error
	})
	return b.view(), err
}

func (b archiveBatch) check(ctx context.Context, s *storefront.Service) error {
	counts := map[string]int{}
	for _, r := range b.Changes {
		if r.Model == "" {
			counts[r.Connection] = 0
		} else {
			counts[r.Connection]++
		}
	}
	for _, r := range b.Changes {
		if n, ok := counts[r.Connection]; ok {
			// Export locks the catalog. Never touch credentials, delete a channel, or
			// retire a newly imported binding after that channel has been repurposed.
			bundle, err := s.ExportChannel(ctx, r.Connection)
			if err != nil {
				return err
			}
			if r.NewChannel && len(bundle.Models) != n {
				return models.ErrConflict
			}
			delete(counts, r.Connection)
		}
		stamp, _, err := archiveStamp(s, &r)
		if err != nil {
			return err
		}
		if stamp != r.Stamp {
			return models.ErrConflict
		}
	}
	return nil
}

func (r archiveUndo) restore(ctx context.Context, s *storefront.Service, actor string) error {
	if r.BeforeOrder != nil {
		if err := s.SetTransferOrder(ctx, r.Connection, *r.BeforeOrder); err != nil {
			return err
		}
	}
	if r.Model == "" {
		return nil
	}
	tx := s.DB
	d, err := definition(tx, s, r.Model)
	if err != nil {
		return err
	}
	if r.Before == nil {
		return s.ArchiveModel(ctx, r.Model, d.ChannelVersion)
	}
	if err := r.restoreBinding(ctx, s, d.ChannelVersion); err != nil {
		return err
	}
	restored, err := definition(tx, s, r.Model)
	if err != nil {
		return err
	}
	state, err := readCopySource(tx, restored)
	if err != nil {
		return err
	}
	if err := r.restoreSale(tx, actor, state); err != nil {
		return err
	}
	return r.restoreCost(tx, actor, state)
}

func (r archiveUndo) restoreBinding(ctx context.Context, s *storefront.Service, version int64) error {
	var c models.Connection
	if err := s.DB.Select("enabled").First(&c, "id=?", r.Connection).Error; err != nil {
		return err
	}
	input := r.Before.DisabledInput(r.Connection)
	input.Version = version
	if c.Enabled {
		input.Enabled = &r.Enabled
	}
	saved, err := s.SaveTransferModel(ctx, r.Model, input, *r.Before)
	if err != nil {
		return err
	}
	// A disabled connection may still have an individually enabled binding.
	// Restore its original switch and gateway management flag under the same
	// catalog lock without ever enabling the connection or skipping validation
	// for a live endpoint.
	result := s.DB.Model(&models.Published{}).Where("id=? AND version=?", r.Model, saved.Version).
		Updates(map[string]any{"admin_managed": r.Managed, "enabled": r.Enabled})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return models.ErrConflict
	}
	return nil
}

// Chat capability revisions advance on restoration. Rebind only prices that
// matched the original capability. Keep previously stale prices stale.
func (r archiveUndo) restoreSale(tx *gorm.DB, actor string, state copySource) error {
	if r.SaleID == "" {
		if state.Sale == nil {
			return nil
		}
		return tx.Model(&Book{}).Where("model_id=?", r.Model).Updates(map[string]any{
			"version": state.BookVersion + 1, "revision_id": nil}).Error
	}
	var old Price
	if err := tx.Where("id=? AND model_id=?", r.SaleID, r.Model).Take(&old).Error; err != nil {
		return err
	}
	if old.TemplateRevision == r.Revision {
		old.TemplateRevision = state.Revision
	}
	if state.Sale != nil && state.Sale.ID == old.ID && state.Sale.TemplateRevision == old.TemplateRevision {
		return nil
	}
	if err := decodePrice(&old); err != nil {
		return err
	}
	_, err := publishPriceTx(tx, actor, r.Model, PriceInput{Version: state.BookVersion,
		TemplateRevision: old.TemplateRevision, Rules: old.Rules})
	return err
}

func (r archiveUndo) restoreCost(tx *gorm.DB, actor string, state copySource) error {
	var p gateway.Procurement
	if r.CostID == "" {
		if state.Cost.ID == "" {
			return nil
		}
		p.TemplateRevision, p.Tiers = state.Revision, []gateway.ProcurementTier{}
	} else {
		if err := tx.Where("id=? AND model_id=?", r.CostID, r.Model).Take(&p).Error; err != nil {
			return err
		}
		if p.TemplateRevision == r.Revision {
			p.TemplateRevision = state.Revision
		}
		if p.ID == state.Cost.ID && p.TemplateRevision == state.Cost.TemplateRevision {
			return nil
		}
	}
	p.ID, p.ModelID, p.CreatedBy, p.Version, p.CreatedAt = newID(), r.Model, actor, state.Cost.Version+1, time.Time{}
	return tx.Create(&p).Error
}

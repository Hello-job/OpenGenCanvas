package models

import (
	"context"
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type trialKey struct{}
type trialGrant struct {
	actor, model string
	draft        bool
}

// A grant is scoped to a single saved binding within the administrator's acceptance
// transaction. It never changes publication, credentials, sales permissions or health.
func (s *Directory) AuthorizeTrial(tx *gorm.DB, actor, id string, version, connectionVersion int64) (
	context.Context, PricingDefinition, error) {
	ctx := tx.Statement.Context
	var none PricingDefinition
	if !ValidID(id) || version < 1 || connectionVersion < 1 {
		return ctx, none, ErrInvalid
	}
	if err := LockCatalogTx(tx); err != nil {
		return ctx, none, err
	}
	var u struct{ ID string }
	err := tx.Table("users").Clauses(clause.Locking{Strength: "SHARE"}).
		Where("id=? AND role='admin' AND NOT disabled", actor).Take(&u).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ctx, none, ErrNotFound
	}
	if err != nil {
		return ctx, none, err
	}
	rows, err := s.WithDB(tx).GatewayDefinitions(ctx, id)
	if err != nil {
		return ctx, none, err
	}
	if len(rows) != 1 {
		return ctx, none, ErrNotFound
	}
	d := rows[0]
	if d.ChannelVersion != version || d.ConnectionVersion != connectionVersion {
		return ctx, none, ErrConflict
	}
	ctx = context.WithValue(ctx, trialKey{}, trialGrant{actor: actor, model: id})
	return ctx, d, nil
}

// NewDraftTrial creates a binding inside the paid trial transaction. Callers
// must archive it before commit so it remains a historical order reference only.
func (s *Directory) NewDraftTrial(tx *gorm.DB, actor string, in ModelInput, connectionVersion int64) (
	context.Context, PricingDefinition, error,
) {
	ctx := tx.Statement.Context
	if in.Version != 0 {
		return ctx, PricingDefinition{}, ErrInvalid
	}
	enabled := true
	in.Enabled = &enabled
	row, err := s.WithDB(tx).SaveModel(ctx, "", in)
	if err != nil {
		return ctx, PricingDefinition{}, err
	}
	ctx, d, err := s.AuthorizeTrial(tx, actor, row.ID, row.Version, connectionVersion)
	if err == nil {
		ctx = context.WithValue(ctx, trialKey{}, trialGrant{actor: actor, model: row.ID, draft: true})
	}
	return ctx, d, err
}

func AuthorizedTrial(ctx context.Context, actor, model string) bool {
	g, ok := ctx.Value(trialKey{}).(trialGrant)
	return ok && g.actor == actor && g.model == model
}

func AuthorizedDraftTrial(ctx context.Context, actor, model string) bool {
	g, ok := ctx.Value(trialKey{}).(trialGrant)
	return ok && g.actor == actor && g.model == model && g.draft
}
func TrialBinding(ctx context.Context, id string) bool {
	g, ok := ctx.Value(trialKey{}).(trialGrant)
	return ok && g.model == id
}

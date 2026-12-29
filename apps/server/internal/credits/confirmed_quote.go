package credits

import (
	"errors"
	"opengencanvas.local/server/internal/models"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func quoteDigest(in QuoteInput) string {
	if len(in.InputAssetIDs) == 0 {
		in.InputAssetIDs = nil
	}
	if len(in.InputVideoAssetIDs) == 0 {
		in.InputVideoAssetIDs = nil
	}
	if in.Action == "generation" || in.Action == videoReferenceAction && len(in.InputVideoAssetIDs) > 0 {
		in.Action = ""
	}
	return digest(in)
}

func saveQuote(tx *gorm.DB, actor string, in QuoteInput, q quotePrice, references int) (Quote, error) {
	cost, unit, quantity, err := standardPriceAmount(q.rule, in, references)
	if err != nil {
		return Quote{}, err
	}
	if err = q.frozen.prepareItemSales(q.rule, in, references); err != nil {
		return Quote{}, err
	}
	cost, err = groupedFixed(q.frozen, q.rule, cost, quantity, references)
	if err != nil {
		return Quote{}, err
	}
	return savePricedQuote(tx, actor, in, q, cost, unit, quantity)
}

func savePricedQuote(
	tx *gorm.DB, actor string, in QuoteInput, q quotePrice, cost int64, unit string, quantity int64,
) (Quote, error) {
	now, err := dbNow(tx)
	if err != nil {
		return Quote{}, err
	}
	quote := Quote{
		ID: q.id, ScopeID: in.ScopeID, ActorID: actor, ModelID: in.ModelID, ChannelModelID: q.channelID,
		TemplateRevision: in.TemplateRevision, PriceRevisionID: q.revision, InputHash: quoteDigest(in),
		Amount: cost, Unit: unit, Quantity: quantity,
		ExpiresAt: now.Add(5 * time.Minute), BillingMode: q.mode,
	}
	quote.ConfirmationHash, err = confirmationHash(tx, quote, q.mode)
	if err != nil {
		return Quote{}, err
	}
	if q.draftKey != nil {
		key := digest(
			[]any{
				*q.draftKey,
				actor,
				in.ScopeID,
				in.ModelID,
				in.TemplateRevision,
				quote.InputHash,
				q.channelID,
				q.revision,
				unit,
				quantity,
				cost,
				quote.ConfirmationHash,
			},
		)
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,110))", key).Error; err != nil {
			return Quote{}, err
		}
		var saved Quote
		match := tx.Where(
			"actor_id=? AND draft_key=? AND expires_at>clock_timestamp()+interval '30 seconds'",
			actor,
			key,
		).
			Where(
				"NOT EXISTS (SELECT 1 FROM credit_execution_charges e WHERE e.quote_id=credit_quotes.id)",
			).
			Where("NOT EXISTS (SELECT 1 FROM credit_reservations r WHERE r.quote_id=credit_quotes.id)").
			Order("expires_at DESC").
			Limit(1).
			Find(&saved)
		if match.Error != nil {
			return Quote{}, match.Error
		}
		if match.RowsAffected > 0 {
			saved.BillingMode = q.mode
			return saved, nil
		}
		quote.DraftKey = &key
	}
	err = tx.Create(&quote).Error
	return quote, err
}

// Request replay is resolved before admission. A different request may never reuse this authorization.
func confirmQuote(tx *gorm.DB, in ExecutionInput, expected Quote, mode string) (Quote, error) {
	if !validID(in.ConfirmedQuoteID) {
		return Quote{}, ErrQuote
	}
	var saved Quote
	err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&saved,
		"id=? AND actor_id=? AND scope_id=? AND expires_at>now()",
		in.ConfirmedQuoteID, in.ActorID, in.ScopeID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return Quote{}, ErrQuote
	}
	if err != nil {
		return Quote{}, err
	}
	input := QuoteInput{ScopeID: in.ScopeID, ModelID: in.ModelID, TemplateRevision: in.TemplateRevision,
		Prompt: in.Prompt, Parameters: in.Parameters, Action: in.Action, InputAssetIDs: in.InputAssetIDs,
		InputVideoAssetIDs: in.InputVideoAssetIDs, InputAudioAssetIDs: in.InputAudioAssetIDs}
	if saved.ModelID != in.ModelID || saved.TemplateRevision != in.TemplateRevision ||
		saved.InputHash != quoteDigest(input) || saved.PriceRevisionID != expected.PriceRevisionID ||
		saved.Amount != expected.Amount || saved.Quantity != expected.Quantity || saved.Unit != expected.Unit ||
		(saved.ChannelModelID == nil) != (expected.ChannelModelID == nil) ||
		saved.ChannelModelID != nil && *saved.ChannelModelID != *expected.ChannelModelID {
		return Quote{}, ErrQuote
	}
	expectedHash, err := confirmationHash(tx, saved, mode)
	if err != nil {
		return Quote{}, err
	}
	if expectedHash != saved.ConfirmationHash {
		return Quote{}, ErrQuote
	}
	var used int64
	if err := tx.Model(&ExecutionCharge{}).Where("quote_id=?", saved.ID).Count(&used).Error; err != nil {
		return Quote{}, err
	}
	if used != 0 {
		return Quote{}, ErrQuote
	}
	return saved, nil
}

func confirmationHash(tx *gorm.DB, q Quote, mode string) (string, error) {
	id := q.ModelID
	if q.ChannelModelID != nil {
		id = *q.ChannelModelID
	}
	var binding struct {
		ConnectionID string
		Version      int64
	}
	err := tx.Table("published_models m").Select("m.connection_id,c.version").
		Joins("JOIN provider_connections c ON c.id=m.connection_id").
		Where("m.id=? AND (m.enabled OR ?) AND c.enabled AND m.archived_at IS NULL", id,
			models.AuthorizedTrial(tx.Statement.Context, q.ActorID, id)).Take(&binding).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", ErrQuote
	}
	if err != nil {
		return "", err
	}
	group, err := currentGroup(tx, q.ActorID, id, nil)
	if err != nil {
		return "", err
	}
	return digest([]any{mode, binding, group.ID, group.Version, group.Platform.Version}), nil
}

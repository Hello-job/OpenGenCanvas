package credits

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"opengencanvas.local/server/internal/database"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/scope"
)

// An interactive submission can create several orders. Calculate them inside the normal
// acceptance transaction. If a new confirmation is needed, roll back the whole submission
// (including River inserts) before issuing the short-lived, single-use authorization.
type approvalKey struct{}
type batchKey struct{}
type agentSendKey struct{}
type agentMediaApprovalKey struct{}
type confirmation struct {
	ID                   string `gorm:"primaryKey"`
	ActorID, Fingerprint string
	Amount               int64
	ExpiresAt            time.Time
}

func (confirmation) TableName() string { return "credit_confirmations" }

type ConfirmationRequired struct {
	ScopeName   string    `json:"scopeName,omitempty"`
	ScopeID     string    `json:"scopeId,omitempty"`
	RunLimit    string    `json:"runLimit,omitempty"`
	Remaining   string    `json:"remaining,omitempty"`
	ID          string    `json:"id"`
	Amount      int64     `json:"amount,string"`
	Count       int       `json:"count"`
	ReserveOnly bool      `json:"reserveOnly"`
	ExpiresAt   time.Time `json:"expiresAt"`
}

func (*ConfirmationRequired) Error() string { return "credit_confirmation_required" }

type approvalBatch struct {
	runLimit, remaining      *int64
	supplied, actor, scopeID string
	hashes                   []string
	total                    int64
	variable, unconfirmed    bool
}

// SubmitCreation authorizes only the current creation request, never a later retry at a new price.
const SubmitCreation = "submit"

func WithConfirmation(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, approvalKey{}, id)
}

// WithAgentSend treats sending a web conversation turn as authorization for its inference budget.
func WithAgentSend(ctx context.Context, preview string) context.Context {
	return context.WithValue(ctx, agentSendKey{}, preview)
}

// AuthorizeAgentMediaTx binds an already approved Agent generation to its root order.
func AuthorizeAgentMediaTx(tx *gorm.DB, parent string) *gorm.DB {
	return tx.WithContext(context.WithValue(tx.Statement.Context, agentMediaApprovalKey{}, parent))
}

func Admission(ctx context.Context, db *database.DB, fn func(*gorm.DB, *sql.Tx) error) error {
	supplied, interactive := ctx.Value(approvalKey{}).(string)
	if !interactive {
		return db.Transaction(ctx, fn)
	}
	b := &approvalBatch{supplied: supplied}
	err := db.Transaction(context.WithValue(ctx, batchKey{}, b), func(tx *gorm.DB, sqlTx *sql.Tx) error {
		if err := fn(tx, sqlTx); err != nil {
			return err
		}
		return b.confirm(tx)
	})
	var pending *ConfirmationRequired
	if !errors.As(err, &pending) {
		return err
	}
	// Never hold an account or canvas lock while waiting for the user.
	if err := b.issue(db.ORM.WithContext(ctx), pending); err != nil {
		return err
	}
	return pending
}

func recordApproval(tx *gorm.DB, in ExecutionInput, c ExecutionCharge, frozen PriceSnapshot) error {
	b, _ := tx.Statement.Context.Value(batchKey{}).(*approvalBatch)
	if !enforced(c.Mode) || c.Amount == nil || c.Kind == "agent_model" {
		return nil
	}
	// The draft trial accepts an explicit signed-in administrator debit and
	// checks its limit inside the transaction that reserves it.
	if models.AuthorizedDraftTrial(tx.Statement.Context, c.ActorID, c.ModelID) {
		return nil
	}
	if preview, sent := tx.Statement.Context.Value(agentSendKey{}).(string); sent && b != nil &&
		c.Kind == "agent" && c.Action == "inference" && c.IsBudget && c.ParentBusinessID == nil {
		if preview == "" || preview == budgetPreview(in, frozen, *c.Amount, c.Mode) {
			return nil
		}
		if b.supplied == SubmitCreation {
			return ErrQuote
		}
	}
	if parent, _ := tx.Statement.Context.Value(agentMediaApprovalKey{}).(string); parent != "" &&
		in.ParentBusinessID == parent && c.ScopeID == scope.PersonalID(c.ActorID) && c.Action == "generation" &&
		(c.Kind == "image" || c.Kind == "video" || c.Kind == "audio") {
		return nil
	}
	// Workers may spend an existing Agent budget or consume an explicit fixed quote.
	// A missing HTTP context must never authorize a new independent debit.
	if b == nil {
		if *c.Amount > 0 && in.ConfirmedQuoteID == "" {
			return ErrQuote
		}
		return nil
	}
	return b.addExecution(tx, in, c, frozen)
}

func (b *approvalBatch) addExecution(tx *gorm.DB, in ExecutionInput, c ExecutionCharge, frozen PriceSnapshot) error {
	if b.actor != "" && b.actor != c.ActorID {
		return ErrForbidden
	}
	b.actor = c.ActorID
	if len(b.hashes) == 0 {
		b.scopeID = c.ScopeID
	} else if b.scopeID != c.ScopeID {
		b.scopeID = ""
	}
	if c.RunLimit != nil {
		b.runLimit = c.RunLimit
	}
	total, err := addCharge(b.total, *c.Amount, nil)
	if err != nil {
		return err
	}
	b.total = total
	b.variable = b.variable || c.IsBudget || c.PricingStatus == "metered"
	direct := b.supplied == SubmitCreation && c.ParentBusinessID == nil
	b.unconfirmed = b.unconfirmed || (in.ConfirmedQuoteID == "" && !direct)
	binding, err := confirmationHash(tx, Quote{ActorID: c.ActorID, ModelID: c.ModelID,
		ChannelModelID: c.ChannelModelID}, c.Mode)
	if err != nil {
		return err
	}
	b.hashes = append(b.hashes, digest([]any{c.ActorID, c.ScopeID, c.ModelID, c.TemplateRevision,
		c.Kind, c.Action, c.InputHash, b.runLimit, b.remaining, c.ChannelModelID, c.PriceRevisionID, c.Amount, binding,
		frozen.GatewayPolicy, frozen.WholeCredits, in.InputLimit, in.OutputLimit, in.BudgetCalls}))
	return nil
}

func (b *approvalBatch) confirm(tx *gorm.DB) error {
	if len(b.hashes) == 0 || !b.unconfirmed || b.total == 0 {
		return nil
	}
	if b.supplied != "" && b.supplied != "request" {
		if !validID(b.supplied) {
			return ErrQuote
		}
		res := tx.Where("id=? AND actor_id=? AND fingerprint=? AND amount=? AND expires_at>clock_timestamp()",
			b.supplied, b.actor, digest(b.hashes), b.total).Delete(&confirmation{})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 1 {
			return nil
		}
	}
	var target string
	if strings.HasPrefix(b.scopeID, "team:") {
		if err := tx.Model(&scope.Team{}).
			Select("name").
			Where("id=?", strings.TrimPrefix(b.scopeID, "team:")).
			Scan(&target).Error; err != nil {
			return err
		}
	}
	return &ConfirmationRequired{
		ScopeName:   target,
		ScopeID:     b.scopeID,
		RunLimit:    minorText(b.runLimit),
		Remaining:   minorText(b.remaining),
		Amount:      b.total,
		Count:       len(b.hashes),
		ReserveOnly: b.variable,
	}
}

func (b *approvalBatch) issue(db *gorm.DB, pending *ConfirmationRequired) error {
	return db.Transaction(func(tx *gorm.DB) error {
		now, err := dbNow(tx)
		if err != nil {
			return err
		}
		const cleanup = "DELETE FROM credit_confirmations WHERE id IN (" +
			"SELECT id FROM credit_confirmations WHERE expires_at<=? " +
			"ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)"
		if err = tx.Exec(cleanup, now).Error; err != nil {
			return err
		}
		pending.ID, pending.ExpiresAt = newID(), now.Add(5*time.Minute)
		return tx.Create(&confirmation{ID: pending.ID, ActorID: b.actor, Fingerprint: digest(b.hashes),
			Amount: b.total, ExpiresAt: pending.ExpiresAt}).Error
	})
}

// Package credits owns model pricing, shadow metering, execution snapshots,
// scope balances, and the credit ledger.
package credits

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/apimart"
	"opengencanvas.local/server/internal/gateway"
	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

const MaxAmount int64 = 9000000000000000

var (
	ErrInvalid             = errors.New("invalid_credit_request")
	ErrProgram             = errors.New("invalid_meter_program")
	ErrForbidden           = errors.New("credit_forbidden")
	ErrConflict            = errors.New("credit_version_changed")
	ErrFunds               = errors.New("credit_insufficient")
	ErrConversationBusy    = errors.New("credit_conversation_busy")
	ErrLedger              = errors.New("credit_ledger_inconsistent")
	ErrPricing             = errors.New("pricing_unavailable")
	ErrMetered             = errors.New("pricing_metered")
	ErrSupplierUnavailable = errors.New("supplier_price_unavailable")
	ErrQuote               = errors.New("credit_quote_changed")
)

type Service struct {
	DB      *gorm.DB
	Models  *storefront.Service
	APIMart *apimart.Client
	Storage *storage.Store
}
type State struct {
	ScopeID string `gorm:"primaryKey"`
	Version int64
}

func (State) TableName() string { return "credit_scopes" }

type Account struct {
	ID        string `json:"id" gorm:"primaryKey"`
	ScopeID   string `json:"scopeId"`
	MemberID  string `json:"memberId"`
	Available int64  `json:"available,string"`
	Reserved  int64  `json:"reserved,string"`
	Email     string `json:"email" gorm:"->;-:migration"`
}

func (Account) TableName() string { return "credit_accounts" }

type Operation struct {
	ID          string    `json:"id" gorm:"primaryKey"`
	ScopeID     string    `json:"scopeId"`
	ActorID     string    `json:"actorId"`
	RequestID   string    `json:"requestId"`
	RequestHash string    `json:"-"`
	Kind        string    `json:"kind"`
	Reason      string    `json:"reason"`
	Version     int64     `json:"version"`
	CreatedAt   time.Time `json:"createdAt"`
}

func (Operation) TableName() string { return "credit_operations" }

type Entry struct {
	ID             int64  `json:"id,string" gorm:"primaryKey"`
	OperationID    string `json:"operationId"`
	AccountID      string `json:"accountId"`
	AvailableDelta int64  `json:"availableDelta,string"`
	ReservedDelta  int64  `json:"reservedDelta,string"`
}

func (Entry) TableName() string { return "credit_entries" }

type Statement struct {
	Operation
	Entries []Entry `json:"entries" gorm:"-"`
}
type Overview struct {
	SalesName       string    `json:"salesName,omitempty"`
	SalesMultiplier int64     `json:"salesMultiplier,omitempty"`
	ScopeID         string    `json:"scopeId"`
	Version         int64     `json:"version"`
	BillingMode     string    `json:"billingMode"`
	CanManage       bool      `json:"canManage"`
	Accounts        []Account `json:"accounts"`
}
type ScopeBalance struct {
	ScopeID   string `json:"scopeId"`
	Name      string `json:"name"`
	Kind      string `json:"kind"`
	Available int64  `json:"available,string"`
	Reserved  int64  `json:"reserved,string"`
}
type ScopePage struct {
	Items []ScopeBalance `json:"items"`
	Total int64          `json:"total"`
}
type Mutation struct {
	RequestID string `json:"requestId"`
	Version   int64  `json:"version"`
	Amount    string `json:"amount"`
	Reason    string `json:"reason"`
	MemberID  string `json:"memberId,omitempty"`
}
type Rule struct {
	Program              *metering.Program `json:"program,omitempty"`
	AutoExtras           bool              `json:"autoExtras,omitempty"`
	GatewayFixedRate     string            `json:"gatewayFixedRate,omitempty"`
	GatewayMultiplierBPS int64             `json:"gatewayMultiplierBps,omitempty"`
	GatewayQuotaPerUnit  int64             `json:"gatewayQuotaPerUnit,omitempty"`
	BillMinorPerUSD      string            `json:"billMinorPerUsd,omitempty"`
	GlobalVersion        int64             `json:"globalVersion,omitempty"`
	Items                []ChargeItem      `json:"items,omitempty"`
	// An explicit cost unit pins an independent sale during bulk repricing.
	CostUnit           string                 `json:"costUnit,omitempty"`
	Reserve            string                 `json:"reserve,omitempty"`
	Action             string                 `json:"action,omitempty"`
	When               map[string]any         `json:"when"`
	Unit               string                 `json:"unit"`
	Rate               string                 `json:"rate"`
	ReferenceImageRate string                 `json:"referenceImageRate,omitempty"`
	Free               bool                   `json:"free"`
	Tokens             *TokenRates            `json:"tokens,omitempty"`
	Cost               *gateway.SupplierRates `json:"cost,omitempty"`
	Sale               *CurrencySale          `json:"sale,omitempty"`
	Estimate           *VideoEstimateRule     `json:"estimate,omitempty"`
	Settlement         string                 `json:"settlement,omitempty"`
}

// TokenRates are minor units per million tokens. Cached input is a subset of input.
type TokenRates struct {
	Input       string  `json:"input"`
	Output      string  `json:"output"`
	CachedInput *string `json:"cachedInput,omitempty"`
}
type Price struct {
	ID               string    `json:"id" gorm:"primaryKey"`
	ModelID          string    `json:"modelId"`
	Version          int64     `json:"version"`
	TemplateRevision string    `json:"templateRevision"`
	RulesJSON        string    `json:"-" gorm:"column:rules;type:jsonb"`
	Rules            []Rule    `json:"rules" gorm:"-"`
	CreatedBy        string    `json:"createdBy"`
	CreatedAt        time.Time `json:"createdAt"`
}

func (Price) TableName() string { return "model_price_revisions" }

type Book struct {
	ModelID    string `gorm:"primaryKey"`
	Version    int64
	RevisionID *string
}

func (Book) TableName() string { return "model_price_books" }

type PriceInput struct {
	ReplaceReceiptPricing bool   `json:"replaceReceiptPricing,omitempty"`
	Version               int64  `json:"version"`
	TemplateRevision      string `json:"templateRevision"`
	Rules                 []Rule `json:"rules"`
}

// SupplierDraftTier contains supplier prices only. It is never consumed by execution.
type PriceModel struct {
	gateway.GatewayItem
	EstimatePlugin *EstimatePluginSetting `json:"estimatePlugin,omitempty"`
	Listed         bool                   `json:"listed"`
	ListingVersion int64                  `json:"listingVersion"`
	Version        int64                  `json:"version"`
	Price          *Price                 `json:"price"`
}
type QuoteInput struct {
	referenceMS        int64
	InputVideoAssetIDs []string       `json:"inputVideoAssetIds,omitempty"`
	InputAudioAssetIDs []string       `json:"inputAudioAssetIds,omitempty"`
	ProductTool        string         `json:"productTool,omitempty"`
	ProductToolVersion *int64         `json:"productToolVersion,omitempty"`
	Action             string         `json:"action,omitempty"`
	ScopeID            string         `json:"scopeId"`
	ModelID            string         `json:"modelId"`
	TemplateRevision   string         `json:"templateRevision"`
	Parameters         map[string]any `json:"parameters"`
	InputAssetIDs      []string       `json:"inputAssetIds,omitempty"`
	Prompt             string         `json:"prompt"`
}
type Quote struct {
	DraftKey         *string   `json:"-"`
	ConfirmationHash string    `json:"-"`
	ChannelModelID   *string   `json:"-"`
	ID               string    `json:"id" gorm:"primaryKey"`
	ScopeID          string    `json:"scopeId"`
	ActorID          string    `json:"actorId"`
	ModelID          string    `json:"modelId"`
	TemplateRevision string    `json:"templateRevision"`
	PriceRevisionID  string    `json:"priceRevisionId"`
	InputHash        string    `json:"inputHash"`
	Amount           int64     `json:"amount,string"`
	Unit             string    `json:"unit"`
	Quantity         int64     `json:"quantity,string"`
	ExpiresAt        time.Time `json:"expiresAt"`
	CreatedAt        time.Time `json:"createdAt"`
	BillingMode      string    `json:"billingMode" gorm:"-"`
}

func (Quote) TableName() string { return "credit_quotes" }

type Reservation struct {
	ID         string    `json:"id" gorm:"primaryKey"`
	BusinessID string    `json:"businessId"`
	QuoteID    string    `json:"quoteId"`
	ScopeID    string    `json:"scopeId"`
	ActorID    string    `json:"actorId"`
	AccountID  string    `json:"accountId"`
	Amount     int64     `json:"amount,string"`
	Consumed   int64     `json:"consumed,string"`
	Refunded   int64     `json:"refunded,string"`
	State      string    `json:"state"`
	CreatedAt  time.Time `json:"createdAt"`
}

func (Reservation) TableName() string { return "credit_reservations" }
func newID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	h := hex.EncodeToString(b)
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}
func validID(s string) bool {
	if len(s) != 36 || s[8] != '-' || s[13] != '-' || s[18] != '-' || s[23] != '-' || s != strings.ToLower(s) {
		return false
	}
	_, e := hex.DecodeString(strings.ReplaceAll(s, "-", ""))
	return e == nil
}
func amount(s string, signed bool) (int64, error) {
	n, e := strconv.ParseInt(s, 10, 64)
	if e != nil || strconv.FormatInt(n, 10) != s || n > MaxAmount || n < -MaxAmount || (!signed && n < 0) {
		return 0, ErrInvalid
	}
	return n, nil
}

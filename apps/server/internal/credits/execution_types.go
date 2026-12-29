package credits

import (
	"encoding/json"
	"time"

	"opengencanvas.local/server/internal/metering"
	"opengencanvas.local/server/internal/models"
	"opengencanvas.local/server/internal/storage"
	"opengencanvas.local/server/internal/storefront"
)

// PriceSnapshot freezes an entire price revision at business acceptance. Child
// model calls select their action from this revision, never the current book.
type PriceSnapshot struct {
	PayPerUse           bool                       `json:"payPerUse,omitempty"`
	Expression          *metering.Frozen           `json:"expression,omitempty"`
	RetailExtras        string                     `json:"retailExtras,omitempty"`
	AutoExtras          bool                       `json:"autoExtras,omitempty"`
	InputLimit          int64                      `json:"inputLimit,omitempty"`
	OutputLimit         int64                      `json:"outputLimit,omitempty"`
	BudgetCalls         int                        `json:"budgetCalls,omitempty"`
	LegacyMilli         bool                       `json:"legacyMilli,omitempty"`
	Sales               *SalesTerms                `json:"sales,omitempty"`
	Valuation           *GlobalPolicy              `json:"valuation,omitempty"`
	Direct              *storefront.RouteSelection `json:"direct,omitempty"`
	Channel             *ChannelSnapshot           `json:"channel,omitempty"`
	GatewayPolicy       *GlobalPolicy              `json:"gatewayPolicy,omitempty"`
	GatewayQuotaPerUnit int64                      `json:"gatewayQuotaPerUnit,omitempty"`
	BillMinorPerUSD     string                     `json:"billMinorPerUsd,omitempty"`
	AdditionalSale      int64                      `json:"additionalSale,omitempty"`
	Supplier            *SupplierMeter             `json:"supplier,omitempty"`
	Status              string                     `json:"status"`
	Reason              string                     `json:"reason"`
	Price               *Price                     `json:"price"`
	Tokens              *TokenRates                `json:"tokens,omitempty"`
	TokenSale           *CurrencySale              `json:"tokenSale,omitempty"`
	Settlement          string                     `json:"settlement,omitempty"`
	VideoTokens         *VideoTokenEstimate        `json:"videoTokens,omitempty"`
	WholeCredits        bool                       `json:"wholeCredits,omitempty"`
}
type ExecutionInput struct {
	PayPerUse          bool
	RunLimit           string
	ConfirmedQuoteID   string
	InputAssetIDs      []string
	Route              storefront.RouteSelection
	InputVideoAssetIDs []string
	InputAudioAssetIDs []string
	Storage            *storage.Store

	InputLimit, OutputLimit                                                                                       int64
	BusinessID, ParentBusinessID, ActorID, ScopeID, ModelID, ModelName, TemplateRevision, InputHash, Kind, Action string
	Parameters                                                                                                    map[string]any
	Prompt                                                                                                        string
	BudgetCalls                                                                                                   int
	Frozen                                                                                                        *PriceSnapshot
	HasReferenceVideo                                                                                             bool
	ReferenceImages                                                                                               int
}
type ExecutionCharge struct {
	RunLimit            *int64          `json:"-"`
	ChannelModelID      *string         `json:"-"`
	ChannelSnapshotJSON *string         `json:"-" gorm:"column:channel_snapshot;type:jsonb"`
	RouteAttempt        int             `json:"-"`
	ID                  string          `json:"id" gorm:"primaryKey"`
	BusinessID          string          `json:"businessId"`
	ParentBusinessID    *string         `json:"parentBusinessId"`
	ScopeID             string          `json:"scopeId"`
	ActorID             string          `json:"actorId"`
	SourceMemberID      string          `json:"sourceMemberId"`
	ModelID             string          `json:"modelId"`
	ModelName           string          `json:"modelName"`
	TemplateRevision    string          `json:"templateRevision"`
	InputHash           string          `json:"-"`
	Kind                string          `json:"kind"`
	Action              string          `json:"action"`
	IsBudget            bool            `json:"isBudget"`
	Mode                string          `json:"mode"`
	PricingStatus       string          `json:"pricingStatus"`
	PricingReason       string          `json:"pricingReason"`
	PriceRevisionID     *string         `json:"priceRevisionId"`
	QuoteID             *string         `json:"quoteId"`
	PriceSnapshotJSON   string          `json:"-" gorm:"column:price_snapshot;type:jsonb"`
	Amount              *int64          `json:"amount"`
	Consumed            *int64          `json:"consumed"`
	State               string          `json:"state"`
	UpstreamState       string          `json:"upstreamState"`
	Reason              string          `json:"reason"`
	Usage               json.RawMessage `json:"usage" gorm:"type:jsonb"`
	SupplierBillJSON    *string         `json:"-" gorm:"column:supplier_bill;type:jsonb"`
	Version             int64           `json:"version"`
	CreatedAt           time.Time       `json:"createdAt"`
	UpdatedAt           time.Time       `json:"updatedAt"`
}

func (ExecutionCharge) TableName() string { return "credit_execution_charges" }

// Receipt uses strings for every monetary integer, including shadow estimates.
// Nil amounts mean unpriced, never free.
type Receipt struct {
	PayPerUse       bool    `json:"payPerUse,omitempty"`
	RunLimit        string  `json:"runLimit,omitempty"`
	ID              string  `json:"id"`
	Mode            string  `json:"mode"`
	State           string  `json:"state"`
	PricingStatus   string  `json:"pricingStatus"`
	PricingReason   string  `json:"pricingReason"`
	QuoteID         *string `json:"quoteId"`
	PriceRevisionID *string `json:"priceRevisionId"`
	Amount          *string `json:"amount"`
	Consumed        *string `json:"consumed"`
	UpstreamState   string  `json:"upstreamState"`
	Reason          string  `json:"reason"`
}
type ExecutionView struct {
	AgentSessionID       string                `json:"agentSessionId,omitempty"`
	AgentCanvasID        string                `json:"agentCanvasId,omitempty"`
	PricingUnit          string                `json:"pricingUnit,omitempty"`
	Details              []ExecutionView       `json:"details,omitempty"`
	SalesName            string                `json:"salesName,omitempty"`
	SalesVersion         int64                 `json:"salesVersion,omitempty"`
	SalesEffectiveBPS    int64                 `json:"salesEffectiveBps,omitempty"`
	SalesPlatformBPS     int64                 `json:"salesPlatformBps,omitempty"`
	SalesPlatformVersion int64                 `json:"salesPlatformVersion,omitempty"`
	SalesPricingModelID  string                `json:"salesPricingModelId,omitempty"`
	SalesModelMultiplier int64                 `json:"salesModelMultiplier,omitempty"`
	SalesMultiplier      int64                 `json:"salesMultiplier,omitempty"`
	CostDifference       string                `json:"costDifference,omitempty"`
	ReleasedAmount       string                `json:"releasedAmount,omitempty"`
	HeldAmount           string                `json:"heldAmount,omitempty"`
	HeldMinutes          *int64                `json:"heldMinutes,omitempty"`
	Reviews              []ReviewEntry         `json:"reviews,omitempty"`
	CostVersion          int64                 `json:"costVersion,omitempty"`
	CostSource           string                `json:"costSource,omitempty"`
	EstimatedMargin      *PriceMargin          `json:"estimatedMargin,omitempty"`
	ReceiptMargin        *PriceMargin          `json:"receiptMargin,omitempty"`
	ChannelModelID       string                `json:"channelModelId,omitempty"`
	ChannelName          string                `json:"channelName,omitempty"`
	UpstreamModel        string                `json:"upstreamModel,omitempty"`
	Attempts             []models.RouteAttempt `json:"attempts,omitempty"`
	SupplierEstimate     *SupplierAmount       `json:"supplierEstimate,omitempty"`
	Receipt
	BusinessID       string            `json:"businessId"`
	ParentBusinessID *string           `json:"parentBusinessId"`
	ScopeID          string            `json:"scopeId"`
	ActorID          string            `json:"actorId"`
	SourceMemberID   string            `json:"sourceMemberId"`
	ModelName        string            `json:"modelName"`
	Kind             string            `json:"kind"`
	Action           string            `json:"action"`
	IsBudget         bool              `json:"isBudget"`
	Version          int64             `json:"version"`
	CreatedAt        time.Time         `json:"createdAt"`
	SupplierBill     *metering.Receipt `json:"supplierBill,omitempty"`
	TokenUsage       *TokenUsage       `json:"tokenUsage,omitempty"`
}
type ExecutionPage struct {
	OverdueCount *int64          `json:"overdueCount,omitempty"`
	Items        []ExecutionView `json:"items"`
	NextCursor   *string         `json:"nextCursor"`
}
type ExecutionEvent struct {
	ID            int64     `json:"id,string"`
	ChargeID      string    `json:"chargeId"`
	EventKey      string    `json:"eventKey"`
	RequestHash   string    `json:"-"`
	State         string    `json:"state"`
	UpstreamState string    `json:"upstreamState"`
	Reason        string    `json:"reason"`
	ActorID       string    `json:"actorId"`
	CreatedAt     time.Time `json:"createdAt"`
}

func (ExecutionEvent) TableName() string { return "credit_execution_events" }

type ReconcileInput struct {
	RequestID string `json:"requestId"`
	Version   int64  `json:"version"`
	Outcome   string `json:"outcome"`
	Consumed  string `json:"consumed,omitempty"`
	Reason    string `json:"reason"`
}

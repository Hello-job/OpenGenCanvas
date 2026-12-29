package credits

import (
	"encoding/json"
	"errors"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strconv"
	"strings"
	"time"
)

func ReceiptFor(c ExecutionCharge) Receipt {
	r := Receipt{PayPerUse: c.payPerUse(), RunLimit: minorText(c.RunLimit), ID: c.ID, Mode: c.Mode, State: c.State,
		PricingStatus: c.PricingStatus, PricingReason: c.PricingReason, QuoteID: c.QuoteID,
		PriceRevisionID: c.PriceRevisionID, UpstreamState: c.UpstreamState, Reason: c.Reason}
	if c.Amount != nil {
		v := strconv.FormatInt(*c.Amount, 10)
		r.Amount = &v
	}
	if c.Consumed != nil {
		v := strconv.FormatInt(*c.Consumed, 10)
		r.Consumed = &v
	}
	return r
}
func LegacyReceipt() Receipt {
	return Receipt{Mode: "legacy_exempt", State: "legacy_exempt", PricingStatus: "legacy_exempt", UpstreamState: "not_sent"}
}

// FreezePriceTx reads only the immutable pricing contract. The business module
// has already resolved and authorized this exact model/capability revision.
func FreezePriceTx(tx *gorm.DB, model, revision string) (PriceSnapshot, error) {
	return readPriceTx(tx, model, revision, true)
}
func readPriceTx(tx *gorm.DB, model, revision string, sale bool) (PriceSnapshot, error) {
	result := PriceSnapshot{Status: "unpriced", Reason: "pricing_unavailable"}
	if model == "" {
		result.Status = "unsupported"
		result.Reason = "pricing_model_unavailable"
		return result, nil
	}
	var book Book
	e := tx.First(&book, "model_id=?", model).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		return result, nil
	}
	if e != nil {
		return result, e
	}
	if book.RevisionID == nil {
		return result, nil
	}
	var p Price
	if e = tx.First(&p, "id=?", *book.RevisionID).Error; e != nil {
		return result, e
	}
	if e = decodePrice(&p); e != nil {
		return result, ErrLedger
	}
	result.Price = &p
	if p.TemplateRevision != revision {
		result.Reason = "pricing_revision_changed"
		return result, nil
	}
	if sale && len(p.Rules) > 0 && p.Rules[0].Settlement == GatewaySettlement && p.Rules[0].GatewayFixedRate == "" {
		policy, err := readGlobalPolicy(tx, "SHARE")
		if err != nil {
			return result, err
		}
		conversion, err := convertPolicy(policy.Policy, nil)
		if err != nil || conversion.usd == nil {
			return result, ErrConversion
		}
		result.GatewayPolicy = &policy
		result.GatewayQuotaPerUnit = p.Rules[0].GatewayQuotaPerUnit
	}
	result.Status, result.Reason = "quoted", ""
	return result, nil
}
func FrozenExecutionTx(tx *gorm.DB, business string) (PriceSnapshot, error) {
	var c ExecutionCharge
	if e := tx.Where("business_id=?", business).First(&c).Error; e != nil {
		return PriceSnapshot{}, e
	}
	var snap PriceSnapshot
	if json.Unmarshal([]byte(c.PriceSnapshotJSON), &snap) != nil {
		return snap, ErrLedger
	}
	if c.ChannelSnapshotJSON != nil {
		var current ChannelSnapshot
		if json.Unmarshal([]byte(*c.ChannelSnapshotJSON), &current) != nil {
			return snap, ErrLedger
		}
		snap.Channel = &current
	}
	return snap, nil
}

// BeginExecutionTx freezes the price and billing mode in the caller's acceptance
// transaction. Conversation ceilings constrain usage but never move wallet funds.
func BeginExecutionTx(tx *gorm.DB, in ExecutionInput) (ExecutionCharge, error) {
	var c ExecutionCharge
	limit, err := ParseRunLimit(in.RunLimit)
	if err != nil || limit != nil && (in.Kind != "agent" || in.BudgetCalls < 1 || in.ParentBusinessID != "") {
		return c, ErrInvalid
	}
	if in.BusinessID == "" || len(in.BusinessID) > 180 || in.ActorID == "" ||
		in.ScopeID == "" || in.InputHash == "" || in.BudgetCalls < 0 {
		return c, ErrInvalid
	}
	if e := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,109))", in.BusinessID).Error; e != nil {
		return c, e
	}
	e := tx.First(&c, "business_id=?", in.BusinessID).Error
	if e == nil {
		if minorText(c.RunLimit) != in.RunLimit || c.ScopeID != in.ScopeID || c.ActorID != in.ActorID ||
			c.InputHash != in.InputHash || c.ModelID != in.ModelID || c.TemplateRevision != in.TemplateRevision {
			return c, ErrConflict
		}
		return c, nil
	}
	if !errors.Is(e, gorm.ErrRecordNotFound) {
		return c, e
	}
	frozen, e := executionPrice(tx, in)
	if e != nil {
		return c, e
	}
	mode, e := billingModeForExecution(tx, in, &frozen)
	if e != nil {
		return c, e
	}
	action := in.Action
	if action == "" {
		action = "generation"
	}
	c = ExecutionCharge{RunLimit: limit,
		ID: newID(), BusinessID: in.BusinessID, ScopeID: in.ScopeID, ActorID: in.ActorID,
		ModelID: in.ModelID, ModelName: in.ModelName, TemplateRevision: in.TemplateRevision, InputHash: in.InputHash,
		Kind: in.Kind, Action: action, IsBudget: in.BudgetCalls > 0, Mode: mode,
		PricingStatus: frozen.Status, PricingReason: frozen.Reason,
		State: "reserved", UpstreamState: "not_sent", Usage: json.RawMessage(`{}`), Version: 1,
	}
	if strings.HasPrefix(in.ScopeID, "team:") {
		c.SourceMemberID = in.ActorID
	}
	if in.ParentBusinessID != "" {
		c.ParentBusinessID = &in.ParentBusinessID
	}
	if c.RunLimit != nil && enforced(c.Mode) {
		first, err := firstCallCost(frozen, in)
		if err != nil {
			return c, err
		}
		if first > *c.RunLimit {
			return c, ErrRunLimit
		}
	}
	quote, e := quoteExecution(tx, in, &frozen, &c)
	if e != nil {
		return c, e
	}
	if in.ConfirmedQuoteID != "" && c.QuoteID == nil {
		return c, ErrQuote
	}
	raw, e := json.Marshal(frozen)
	if e != nil {
		return c, ErrInvalid
	}
	c.PriceSnapshotJSON = string(raw)
	if e := reserveExecutionTx(tx, c, quote, frozen, in); e != nil {
		return c, e
	}
	if e = recordApproval(tx, in, c, frozen); e != nil {
		return c, e
	}
	if e = tx.Create(&c).Error; e != nil {
		return c, e
	}
	return c, event(tx, c, "reserved", "execution_accepted", in.ActorID)
}

func quoteExecution(tx *gorm.DB, in ExecutionInput, frozen *PriceSnapshot, c *ExecutionCharge) (Quote, error) {
	frozen.InputLimit, frozen.OutputLimit, frozen.BudgetCalls = in.InputLimit, in.OutputLimit, in.BudgetCalls
	frozen.RetailExtras = ""
	frozen.AdditionalSale = 0
	frozen.AutoExtras = false
	frozen.Expression = nil
	frozen.Tokens = nil
	frozen.TokenSale = nil
	frozen.Settlement = ""
	frozen.VideoTokens = nil
	frozen.BillMinorPerUSD = ""
	frozen.WholeCredits = false
	price := frozen.Price
	if price != nil {
		c.PriceRevisionID = &price.ID
	}
	if price == nil || c.PricingStatus != "quoted" {
		if frozen.Channel == nil {
			return Quote{}, nil
		}
		sample, err := freezeChargeItems(tx, in, &Rule{}, frozen, c.IsBudget)
		if err != nil {
			return Quote{}, err
		}
		return Quote{}, bindChannel(c, frozen, sample, in.ReferenceImages)
	}
	c.Action = videoPricingAction(price, c.Action, in.Kind == "video" && in.HasReferenceVideo)
	rule := selectPriceRule(*price, in.Parameters, c.Action)
	if _, err := saleFactor(*frozen, rule); err != nil {
		return Quote{}, err
	}
	sample, err := freezeChargeItems(tx, in, rule, frozen, c.IsBudget)
	if err != nil {
		return Quote{}, err
	}
	sample.InputVideoAssetIDs = in.InputVideoAssetIDs
	if err := bindChannel(c, frozen, sample, in.ReferenceImages); err != nil {
		return Quote{}, err
	}
	if rule != nil && rule.Program != nil && rule.Program.Metered() {
		frozen.Expression = freezeProgram(rule.Program, sample, in.ReferenceImages)
		return quoteMetered(tx, in, frozen, c, price, rule)
	}
	if rule != nil && (rule.Unit == "token" || c.IsBudget && budgetUsesTokens(*price)) {
		if isSeedanceFormula(rule) {
			frozen.VideoTokens, err = videoPixelEstimate(in.Route.UpstreamModel, sample.Parameters, sample.referenceMS)
			if err != nil {
				return Quote{}, err
			}
		}
		return quoteMetered(tx, in, frozen, c, price, rule)
	}
	return quoteFixedExecution(tx, in, frozen, c, rule, sample, price.ID)
}

func quoteFixedExecution(
	tx *gorm.DB, in ExecutionInput, frozen *PriceSnapshot, c *ExecutionCharge,
	rule *Rule, sample QuoteInput, revision string,
) (Quote, error) {
	// Fixed and free overrides freeze the delivery price. Earlier orders with an explicit
	// settlement in the snapshot still require the original receipt.
	if rule != nil && rule.Settlement == GatewaySettlement && rule.GatewayFixedRate == "" && !c.IsBudget {
		frozen.Settlement = GatewaySettlement
		c.PricingStatus = "metered"
	}
	cost, unit, quantity, err := standardPriceAmount(rule, sample, in.ReferenceImages)
	if err != nil {
		c.PricingStatus, c.PricingReason = "unpriced", "pricing_unavailable"
		return Quote{}, nil
	}
	cost, err = groupedFixed(*frozen, rule, cost, quantity, in.ReferenceImages)
	if err != nil {
		return Quote{}, err
	}
	if c.IsBudget {
		cost, err = groupedBudget(*frozen, in, *rule)
		if err != nil {
			c.PricingStatus, c.PricingReason = "unsupported", "pricing_estimate_overflow"
			return Quote{}, nil
		}
		quantity = int64(in.BudgetCalls)
	}
	return storeExecutionQuote(tx, in, c, revision, cost, unit, quantity)
}

func storeExecutionQuote(
	tx *gorm.DB, in ExecutionInput, c *ExecutionCharge, revision string, cost int64, unit string, quantity int64,
) (Quote, error) {
	now, err := dbNow(tx)
	if err != nil {
		return Quote{}, err
	}
	cost = effectiveBudget(cost, c.RunLimit)
	quote := Quote{
		ID: newID(), ScopeID: c.ScopeID, ActorID: c.ActorID, ModelID: c.ModelID, ChannelModelID: c.ChannelModelID,
		TemplateRevision: c.TemplateRevision, PriceRevisionID: revision, InputHash: c.InputHash,
		Amount: cost, Unit: unit, Quantity: quantity,
		ExpiresAt: now.Add(5 * time.Minute),
	}
	if in.ConfirmedQuoteID != "" {
		confirmed, err := confirmQuote(tx, in, quote, c.Mode)
		if err != nil {
			return Quote{}, err
		}
		quote = confirmed
	} else if err := tx.Create(&quote).Error; err != nil {
		return Quote{}, err
	}
	c.Amount, c.QuoteID = &quote.Amount, &quote.ID
	return quote, nil
}

func budgetUsesTokens(price Price) bool {
	for _, rule := range price.Rules {
		if rule.Unit == "token" && (rule.Action == "inference" || rule.Action == "compaction") {
			return true
		}
	}
	return false
}

func event(tx *gorm.DB, c ExecutionCharge, key, reason, actor string) error {
	return tx.Create(&ExecutionEvent{ChargeID: c.ID, EventKey: key, State: c.State, UpstreamState: c.UpstreamState, Reason: reason, ActorID: actor}).Error
}
func lockedExecution(tx *gorm.DB, business string) (ExecutionCharge, error) {
	var c ExecutionCharge
	e := tx.First(&c, "business_id=?", business).Error
	if errors.Is(e, gorm.ErrRecordNotFound) {
		e = ErrLedger
	}
	if e != nil {
		return c, e
	}
	e = lockExecutionRow(tx, &c)
	return c, e
}

func lockExecutionRow(tx *gorm.DB, c *ExecutionCharge) error {
	if enforced(c.Mode) {
		if err := lockAcceptedScope(tx, c.ScopeID); err != nil {
			return err
		}
	}
	return tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(c, "id=?", c.ID).Error
}
func updateExecution(tx *gorm.DB, c *ExecutionCharge, key, reason, actor, requestHash string, values map[string]any) error {
	if _, changed := values["state"]; changed {
		if err := updateExecutionLedger(tx, *c); err != nil {
			return err
		}
	}
	values["version"] = c.Version + 1
	values["updated_at"] = time.Now().UTC()
	if e := tx.Model(c).Updates(values).Error; e != nil {
		return e
	}
	return tx.Create(&ExecutionEvent{ChargeID: c.ID, EventKey: key, RequestHash: requestHash, State: c.State, UpstreamState: c.UpstreamState, Reason: reason, ActorID: actor}).Error
}

// AdvanceExecutionTx is called only with a durable provider/business fact.
// succeeded means upstream completed but archival is still pending.
func AdvanceExecutionTx(tx *gorm.DB, business, outcome, reason string, usage json.RawMessage) error {
	c, e := lockedExecution(tx, business)
	if e != nil {
		return e
	}
	if outcome == "sent" && enforced(c.Mode) && (c.State != "reserved" || c.UpstreamState != "not_sent") {
		return ErrConflict
	}
	if c.Mode == "legacy_exempt" || c.State == "settled" || c.State == "released" {
		return nil
	}
	values := map[string]any{}
	key := outcome
	previousUsage := c.Usage
	if len(usage) > 0 {
		c.Usage = SanitizeUsage(usage)
		values["usage"] = c.Usage
	}
	switch outcome {
	case "sent":
		if c.RouteAttempt > 0 {
			key += ":" + strconv.Itoa(c.RouteAttempt)
		}
		if c.UpstreamState != "not_sent" {
			return nil
		}
		c.UpstreamState = "sent"
		values["upstream_state"] = c.UpstreamState
	case "succeeded":
		if c.UpstreamState == "succeeded" {
			if string(previousUsage) != "{}" || len(usage) == 0 || string(c.Usage) == "{}" {
				return nil
			}
			key = "supplier_usage_observed"
		}
		c.UpstreamState = "succeeded"
		values["upstream_state"] = c.UpstreamState
	case "settled":
		key, reason, e = settleWithBalanceCheck(tx, &c, values, reason)
		if e != nil {
			return e
		}
		if c.State == "uncertain" && c.Reason == reason {
			return nil
		}
	case "rejected", "failed", "uncertain":
		key = failExecution(&c, values, outcome)
		if key == "" {
			return nil
		}
	default:
		return ErrInvalid
	}
	c.Reason = reason
	values["reason"] = reason
	return updateExecution(tx, &c, key, reason, c.ActorID, "", values)
}

func settleWithBalanceCheck(
	tx *gorm.DB, c *ExecutionCharge, values map[string]any, reason string,
) (string, string, error) {
	key, reason := settleExecution(c, values, reason)
	if c.State != "settled" || c.IsBudget || !c.payPerUse() || c.Consumed == nil || *c.Consumed <= 0 {
		return key, reason, nil
	}
	// Another purchase can finish while tokens stream. Keep the confirmed
	// usage for reconciliation instead of overdrawing or losing the receipt.
	a, err := account(tx, c.ScopeID, "")
	if err != nil {
		return "", "", err
	}
	if a.Available < *c.Consumed {
		c.State, c.Consumed = "uncertain", nil
		values["state"], values["consumed"] = c.State, nil
		key, reason = "payment_pending", ErrFunds.Error()
	}
	return key, reason, nil
}

func failExecution(c *ExecutionCharge, values map[string]any, outcome string) string {
	switch {
	case outcome == "rejected" && c.UpstreamState != "succeeded" && !gatewayDebitRecorded(c):
		c.State, c.UpstreamState = "released", "failed"
	case c.UpstreamState == "not_sent":
		c.State, outcome = "released", "failed"
	case c.State == "uncertain":
		return ""
	default:
		c.State, outcome = "uncertain", "uncertain"
		if c.UpstreamState != "succeeded" {
			c.UpstreamState = "unknown"
		}
	}
	if c.State == "released" {
		zero := int64(0)
		c.Consumed = &zero
		values["consumed"] = c.Consumed
	}
	values["state"], values["upstream_state"] = c.State, c.UpstreamState
	return outcome
}

func settleExecution(c *ExecutionCharge, values map[string]any, reason string) (string, string) {
	c.State, c.UpstreamState = "settled", "succeeded"
	c.Consumed = c.Amount
	key := "settled"
	if c.PricingStatus == "metered" {
		c.Consumed = nil
		var frozen PriceSnapshot
		if json.Unmarshal([]byte(c.PriceSnapshotJSON), &frozen) == nil &&
			(frozen.Expression != nil || frozen.Tokens != nil || frozen.Settlement == GatewaySettlement) {
			base, err := executionSale(frozen, c)
			if cost, err := addCharge(base, frozen.AdditionalSale, err); err == nil {
				cost, err = settledCharge(frozen, c, cost)
				if err != nil {
					reason = "pricing_unavailable"
				} else if c.Amount != nil && cost > *c.Amount {
					reason = "token_reservation_exceeded"
				} else {
					c.Consumed = &cost
				}
			}
		}
		if c.Consumed == nil {
			c.State = "uncertain"
			key, reason = pendingUsage(frozen, reason)
		}
	}
	values["state"], values["upstream_state"], values["consumed"] = c.State, c.UpstreamState, c.Consumed
	return key, reason
}
func ProjectExecutionsTx(tx *gorm.DB, business []string) (map[string]Receipt, error) {
	out := map[string]Receipt{}
	if len(business) == 0 {
		return out, nil
	}
	var rows []ExecutionCharge
	if e := tx.Where("business_id IN ?", business).Find(&rows).Error; e != nil {
		return nil, e
	}
	for _, c := range rows {
		out[c.BusinessID] = ReceiptFor(c)
	}
	return out, nil
}

// A late receipt may resolve an already finalized root, including a delegated call.
func RefreshUncertainBudgetTx(tx *gorm.DB, business string) error {
	var parent ExecutionCharge
	if err := tx.First(&parent, "business_id=?", business).Error; err != nil {
		return err
	}
	if parent.IsBudget && parent.State == "uncertain" {
		return FinishBudgetTx(tx, business)
	}
	return nil
}

// FinishBudgetTx settles only the inference envelope. Media and memory charges
// remain separate children and are never refunded because a parent run failed.
func FinishBudgetTx(tx *gorm.DB, business string) error {
	c, e := lockedExecution(tx, business)
	if e != nil {
		return e
	}
	if c.Mode == "legacy_exempt" || c.State == "settled" || c.State == "released" {
		return nil
	}
	var children []ExecutionCharge
	if e = tx.Where("parent_business_id=? AND kind='agent_model'", business).Find(&children).Error; e != nil {
		return e
	}
	var consumed int64
	priced := true
	unknown := false
	anySettled := false
	for _, child := range children {
		if child.State == "settled" {
			anySettled = true
		}
		if child.State == "reserved" || child.State == "uncertain" {
			unknown = true
		}
		if child.Consumed == nil {
			priced = false
		} else if *child.Consumed > MaxAmount-consumed {
			priced = false
			unknown = true
		} else {
			consumed += *child.Consumed
		}
	}
	state := "settled"
	if len(children) == 0 || !unknown && !anySettled && consumed == 0 {
		state = "released"
	}
	if unknown {
		state = "uncertain"
	}
	if c.Amount != nil && priced && consumed > *c.Amount {
		state = "uncertain"
	}

	var value *int64
	if priced {
		value = &consumed
	}
	if c.State == state && (c.Consumed == nil && value == nil || c.Consumed != nil && value != nil && *c.Consumed == *value) {
		return nil
	}
	c.State, c.Consumed = state, value
	c.Reason = "inference_budget_finalized"
	return updateExecution(tx, &c, "budget:"+state+":"+strconv.FormatInt(c.Version+1, 10), c.Reason, c.ActorID, "", map[string]any{"state": state, "consumed": value, "reason": c.Reason})
}

func quoteMetered(tx *gorm.DB, in ExecutionInput, frozen *PriceSnapshot, c *ExecutionCharge,
	price *Price, rule *Rule,
) (Quote, error) {
	c.PricingStatus = "metered"
	frozen.Tokens = rule.Tokens
	if rule.Unit == "token" {
		frozen.TokenSale = rule.Sale
		frozen.Settlement = rule.Settlement
		frozen.BillMinorPerUSD = rule.BillMinorPerUSD
	}
	if !enforced(c.Mode) {
		return Quote{}, nil
	}
	var cost int64
	var err error
	quantity := int64(1)
	switch {
	case c.IsBudget:
		quantity = int64(in.BudgetCalls)
		cost, err = groupedBudget(*frozen, in, *rule)
	case frozen.Expression != nil:
		cost, err = expressionReserve(*rule, frozen.Expression)
		if err == nil {
			cost, err = groupedAmount(*frozen, rule, cost)
		}
	case mediaCharge(in.Kind):
		cost, _, err = meteredReservation(in, *price, *rule)
		cost, err = pixelFrameReserve(rule, frozen.VideoTokens, cost, err)
		cost, err = addCharge(cost, frozen.AdditionalSale, err)
		if err == nil {
			cost, err = groupedWithExtras(*frozen, rule, cost, frozen.AdditionalSale)
		}
	default:
		cost, err = groupedCeiling(*frozen, in, *rule)
	}
	if err != nil {
		return Quote{}, err
	}
	unit := "token"
	if frozen.Expression != nil {
		unit = "expression"
	}
	return storeExecutionQuote(tx, in, c, price.ID, cost, unit, quantity)
}

func executionPrice(tx *gorm.DB, in ExecutionInput) (PriceSnapshot, error) {
	var e error
	var frozen PriceSnapshot
	if in.Frozen != nil {
		frozen = *in.Frozen
	} else {
		frozen, e = FreezeSelectionTx(tx, in.ModelID, in.TemplateRevision, in.Route)
		if e != nil {
			return frozen, e
		}
	}
	if in.Frozen == nil || in.Action == "memory_extraction" {
		if e := freezeSales(tx, &frozen, in.ActorID, in.ModelID); e != nil {
			return frozen, e
		}
	}
	return frozen, nil
}

func pendingUsage(frozen PriceSnapshot, reason string) (string, string) {
	if reason == "token_reservation_exceeded" {
		if frozen.Expression != nil {
			reason = "meter_reservation_exceeded"
		}
		return "reservation_exceeded", reason
	}
	if frozen.Expression != nil {
		return "usage_pending", "meter_usage_unavailable"
	}
	if frozen.Settlement == APIMartBilledUSD || frozen.Settlement == GatewaySettlement {
		return "usage_pending", "supplier_bill_unavailable"
	}
	return "usage_pending", "token_usage_unavailable"
}
